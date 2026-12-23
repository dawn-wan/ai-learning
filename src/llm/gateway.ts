import { z } from "zod";
import { getDb } from "@/db";
import { llmCalls } from "@/db/schema";
import { embedWithSdk, generateWithSdk, streamWithSdk } from "./adapters/ai-sdk";
import { generateWithMock, streamWithMock } from "./adapters/mock";
import type { GenerateRequest, Message, ResolvedModel, Usage } from "./adapters/types";
import { assertBudget } from "./budget";
import { LlmError, toLlmError } from "./errors";
import { parseModelJson } from "./json";
import { resolveModels } from "./routing";
import { DATA_RULE, type ChatDef, type TaskDef } from "./task";

const MAX_RETRIES = 3;
/** 有备用模型时只重试一次，尽快换过去 */
const MAX_RETRIES_WITH_BACKUP = 1;
/** 有备用模型时，等了这么久才失败的不再重试 */
const SLOW_FAILURE = 30_000;
const MAX_REPAIRS = 2;
const DEFAULT_TIMEOUT = 180_000;

/** 测试里会改小。backoffMs 是退避的基础间隔。 */
export const gatewayConfig = {
  backoffMs: 1000,
  /** 对话迟迟没有第一个字时换备用模型 */
  firstTokenMs: 15_000,
};

type LogEntry = {
  userId: string;
  task: string;
  promptName: string;
  promptVersion: number;
};

const generate = (req: GenerateRequest) =>
  req.model.protocol === "mock" ? generateWithMock(req) : generateWithSdk(req);

async function log(
  entry: LogEntry,
  model: ResolvedModel,
  started: number,
  r: {
    tokensIn: number;
    tokensOut: number;
    status: "ok" | "invalid_output" | "error";
    error?: string;
  },
) {
  await getDb()
    .insert(llmCalls)
    .values({
      ...entry,
      modelId: model.id,
      modelName: `${model.providerName} / ${model.modelId}`,
      tokensIn: r.tokensIn,
      tokensOut: r.tokensOut,
      cost: (r.tokensIn * model.priceIn + r.tokensOut * model.priceOut) / 1_000_000,
      latencyMs: Date.now() - started,
      status: r.status,
      error: r.error?.slice(0, 1000),
    });
}

const backoff = (attempt: number) =>
  new Promise((r) =>
    setTimeout(r, gatewayConfig.backoffMs * 2 ** attempt * (0.75 + Math.random() / 2)),
  );

type Limits = { jsonMode?: "object" | "none"; noTemperature?: boolean };
/** 运行中发现的模型限制，避免每次都先失败一遍 */
const limits = new Map<string, Limits>();

function applyLimits(req: GenerateRequest, l: Limits): GenerateRequest {
  const { capabilities } = req.model;
  return {
    ...req,
    temperature: l.noTemperature ? undefined : req.temperature,
    model: {
      ...req.model,
      capabilities: { ...capabilities, jsonMode: l.jsonMode ?? capabilities.jsonMode },
    },
  };
}

/** 有的模型不接受温度参数或某些结构约束：逐项放宽再试，没有可放宽的返回 null。 */
function loosen(req: GenerateRequest, current: Limits): Limits | null {
  const l = { ...current };
  const { jsonMode } = req.model.capabilities;
  if (req.temperature !== undefined) l.noTemperature = true;
  else if (req.schema && jsonMode !== "none")
    l.jsonMode = jsonMode === "schema" ? "object" : "none";
  else return null;
  return l;
}

/** 单个模型的一次请求：可重试的错误按指数退避重试；有备用模型时尽快放弃。 */
async function withRetry<T>(
  req: GenerateRequest,
  entry: LogEntry,
  send: (req: GenerateRequest) => Promise<T>,
  hasBackup: boolean,
  signal?: AbortSignal,
): Promise<{ result: T; started: number }> {
  let found = limits.get(req.model.id) ?? {};
  req = applyLimits(req, found);
  for (let attempt = 0; ; attempt++) {
    const started = Date.now();
    try {
      const result = await send(req);
      // 放宽后确实成功了才记住，避免因为别的原因报错而一直降级
      limits.set(req.model.id, found);
      return { result, started };
    } catch (e) {
      const err = toLlmError(e);
      await log(entry, req.model, started, {
        tokensIn: 0,
        tokensOut: 0,
        status: "error",
        error: `${err.message}：${err.detail ?? ""}`,
      });
      if (signal?.aborted) throw err;
      const looser = err.kind === "bad_request" ? loosen(req, found) : null;
      if (looser) {
        found = looser;
        req = applyLimits(req, found);
        continue;
      }
      if (!err.retryable || attempt >= (hasBackup ? MAX_RETRIES_WITH_BACKUP : MAX_RETRIES))
        throw err;
      if (hasBackup && (err.kind === "timeout" || Date.now() - started > SLOW_FAILURE)) throw err;
      await backoff(attempt);
    }
  }
}

function buildInstructions<I, O>(def: TaskDef<I, O>): string {
  return [
    def.instructions.trim(),
    DATA_RULE,
    "只输出一个 JSON，不要输出其他文字。公式用 LaTeX，行内用 $...$，独立成行用 $$...$$；JSON 字符串里的反斜杠要写成两个。",
    `JSON 必须符合这个结构：\n${JSON.stringify(z.toJSONSchema(def.schema, { io: "input" }))}`,
  ].join("\n\n");
}

async function runOnModel<I, O>(
  def: TaskDef<I, O>,
  input: I,
  model: ResolvedModel,
  entry: LogEntry,
  params: { temperature?: number; maxOutputTokens?: number },
  hasBackup: boolean,
): Promise<O> {
  const messages: Message[] = [{ role: "user", content: def.prompt(input) }];
  let problem = "";
  for (let repair = 0; repair <= MAX_REPAIRS; repair++) {
    const { result: r, started } = await withRetry(
      {
        model,
        instructions: buildInstructions(def),
        messages,
        schema: def.schema,
        temperature: params.temperature ?? def.temperature,
        maxOutputTokens: params.maxOutputTokens ?? def.maxOutputTokens,
        timeoutMs: def.timeoutMs ?? DEFAULT_TIMEOUT,
        origin: { def, input },
      },
      entry,
      generate,
      hasBackup,
    );
    try {
      const parsed = def.schema.safeParse(parseModelJson(r.text));
      const issue = parsed.success ? def.check?.(parsed.data, input) : undefined;
      // 内容一直不合格、又没有别的模型可换：交给调用方处理，不算任务失败
      if (parsed.success && (!issue || (repair === MAX_REPAIRS && !hasBackup))) {
        await log(entry, model, started, { ...r, status: "ok" });
        return parsed.data;
      }
      problem = issue ?? z.prettifyError(parsed.error!);
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e);
    }
    await log(entry, model, started, { ...r, status: "invalid_output", error: problem });
    messages.push(
      { role: "assistant", content: r.text || "（空）" },
      {
        role: "user",
        content: `上面的输出不符合要求：\n${problem.slice(0, 2000)}\n请修正后重新输出完整的 JSON。`,
      },
    );
  }
  throw new LlmError("invalid_output", "模型多次返回了不符合要求的内容，请重试或更换模型", problem);
}

/**
 * 执行一个 AI 任务，返回通过结构校验的结果。业务代码调用模型的唯一入口。
 * 流程：查预算 → 选模型 → 调用 → 校验并修正 → 失败则换备用模型 → 记录每次调用。
 */
export async function runTask<I, O>(userId: string, def: TaskDef<I, O>, input: I): Promise<O> {
  await assertBudget(userId);
  const { models, params } = await resolveModels(userId, def.task);
  const entry = { userId, task: def.task, promptName: def.name, promptVersion: def.version };
  let last: LlmError | undefined;
  for (const model of models) {
    const hasBackup = model !== models.at(-1);
    try {
      return await runOnModel(def, input, model, entry, params, hasBackup);
    } catch (e) {
      last = toLlmError(e);
    }
  }
  throw last!;
}

/**
 * 流式对话。等到第一段文字才返回，在这之前出错会重试或换备用模型，并直接抛错；
 * 开始输出后再出错，由返回的迭代器抛出。提前停止时用量按字数估算。
 */
export async function streamChat<I>(
  userId: string,
  def: ChatDef<I>,
  input: I,
  messages: Message[],
  signal?: AbortSignal,
): Promise<AsyncGenerator<string, void>> {
  await assertBudget(userId);
  const { models, params } = await resolveModels(userId, def.task);
  const entry = { userId, task: def.task, promptName: def.name, promptVersion: def.version };
  const instructions = `${def.instructions(input)}\n\n${DATA_RULE}`;
  let last: LlmError | undefined;
  for (const model of models) {
    const hasBackup = model !== models.at(-1);
    try {
      const { result, started } = await withRetry(
        {
          model,
          instructions,
          messages,
          temperature: params.temperature ?? def.temperature,
          maxOutputTokens: params.maxOutputTokens ?? def.maxOutputTokens,
          timeoutMs: def.timeoutMs ?? DEFAULT_TIMEOUT,
          origin: { def, input },
        },
        entry,
        async (req) => {
          const slow = new AbortController();
          const stop = signal ? AbortSignal.any([signal, slow.signal]) : slow.signal;
          const it =
            req.model.protocol === "mock" ? streamWithMock(req, stop) : streamWithSdk(req, stop);
          const timer = hasBackup
            ? setTimeout(() => slow.abort(), gatewayConfig.firstTokenMs)
            : undefined;
          const first = await it.next().finally(() => clearTimeout(timer));
          if (first.done) throw new LlmError("provider", "模型没有返回内容，请重试");
          return { it, first: first.value };
        },
        hasBackup,
        signal,
      );
      const promptLength = instructions.length + messages.reduce((n, m) => n + m.content.length, 0);
      return relay(result.it, result.first, async (text, usage, error) =>
        log(entry, model, started, {
          ...(usage ?? {
            tokensIn: Math.ceil(promptLength / 2),
            tokensOut: Math.ceil(text.length / 2),
          }),
          status: error ? "error" : "ok",
          error: error ? `${error.message}：${error.detail ?? ""}` : undefined,
        }),
      );
    } catch (e) {
      last = toLlmError(e);
      if (signal?.aborted) break;
    }
  }
  throw last!;
}

async function* relay(
  it: AsyncGenerator<string, Usage>,
  first: string,
  done: (text: string, usage?: Usage, error?: LlmError) => Promise<void>,
): AsyncGenerator<string, void> {
  let text = first;
  let usage: Usage | undefined;
  let error: LlmError | undefined;
  try {
    yield first;
    for (;;) {
      const r = await it.next();
      if (r.done) {
        usage = r.value;
        return;
      }
      text += r.value;
      yield r.value;
    }
  } catch (e) {
    error = toLlmError(e);
    throw error;
  } finally {
    await it.return({ tokensIn: 0, tokensOut: 0 });
    await done(text, usage, error);
  }
}

/** 计算向量。没有配置向量模型时返回 null，由调用方退回文本相似度。 */
export async function embedTexts(
  userId: string,
  values: string[],
): Promise<{ modelId: string; vectors: number[][] } | null> {
  if (!values.length) return null;
  let model: ResolvedModel;
  try {
    model = (await resolveModels(userId, "embed")).models[0];
  } catch (e) {
    if (e instanceof LlmError && e.kind === "no_model") return null;
    throw e;
  }
  await assertBudget(userId);
  const entry = { userId, task: "embed", promptName: "embed", promptVersion: 1 };
  const started = Date.now();
  try {
    const r = await embedWithSdk(model, values, 60_000);
    await log(entry, model, started, { tokensIn: r.tokens, tokensOut: 0, status: "ok" });
    return { modelId: model.id, vectors: r.embeddings };
  } catch (e) {
    const err = toLlmError(e);
    await log(entry, model, started, {
      tokensIn: 0,
      tokensOut: 0,
      status: "error",
      error: err.detail ?? err.message,
    });
    // 去重和检索只是辅助，向量失败不应该让主流程失败
    return null;
  }
}

/** 测试连接：直接请求指定模型，不走路由和预算，也不重试。 */
export async function probeModel(
  userId: string,
  model: ResolvedModel,
): Promise<{ ok: true; jsonMode: "schema" | "object" | "none" } | { ok: false; message: string }> {
  const entry = { userId, task: "probe", promptName: "probe", promptVersion: 1 };
  const request = async (jsonMode: "schema" | "object" | "none", schema?: z.ZodType) => {
    const started = Date.now();
    const target = { ...model, capabilities: { ...model.capabilities, jsonMode } };
    try {
      const r = await generate({
        model: target,
        instructions: schema ? '只输出 JSON：{"answer":"ok"}' : "只回复 OK",
        messages: [{ role: "user", content: "测试" }],
        schema,
        timeoutMs: 30_000,
      });
      await log(entry, model, started, { ...r, status: "ok" });
      return r.text;
    } catch (e) {
      const err = toLlmError(e);
      await log(entry, model, started, {
        tokensIn: 0,
        tokensOut: 0,
        status: "error",
        error: err.detail ?? err.message,
      });
      throw err;
    }
  };

  if (model.capabilities.embedding) {
    try {
      await embedWithSdk(model, ["测试"], 30_000);
      return { ok: true, jsonMode: "none" };
    } catch (e) {
      return { ok: false, message: toLlmError(e).message };
    }
  }
  try {
    await request("none");
  } catch (e) {
    return { ok: false, message: toLlmError(e).message };
  }
  if (model.protocol === "mock") return { ok: true, jsonMode: "schema" };
  const schema = z.object({ answer: z.string() });
  for (const mode of ["schema", "object"] as const) {
    try {
      if (schema.safeParse(parseModelJson(await request(mode, schema))).success) {
        return { ok: true, jsonMode: mode };
      }
    } catch {
      // 不支持这种方式，继续试下一种
    }
  }
  return { ok: true, jsonMode: "none" };
}
