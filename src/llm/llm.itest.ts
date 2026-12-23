import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { closeDb, getDb } from "@/db";
import { DEFAULT_USER_ID } from "@/db/default-user";
import { budgets, llmCalls, llmModels, llmProviders, llmRoutes } from "@/db/schema";
import {
  addModel,
  createProvider,
  enableDemo,
  getLlmSettings,
  getLlmState,
  getUsage,
  setBudgets,
  setRoute,
  testModel,
  updateModel,
  updateProvider,
} from "@/features/llm-settings/service";
import { createTestUser } from "@/test-utils";
import { clearMocks, setMock } from "./adapters/mock";
import { getBudgetStatus } from "./budget";
import { gatewayConfig, runTask, streamChat } from "./gateway";
import { defineChat, defineTask } from "./task";
import { questionGenerate, type QuestionDraft } from "./tasks/question";

type Reply = {
  status: number;
  content?: string;
  hang?: boolean;
  /** 流式返回的片段；最后一个是 null 表示中途断开 */
  chunks?: (string | null)[];
  /** 流式返回的第一条后面少一个空行 */
  glued?: boolean;
  /** 流式返回的不是 JSON */
  broken?: boolean;
};
type Seen = {
  model: string;
  auth: string;
  format?: string;
  temperature?: number;
  messages: { role: string }[];
};

/** 本地假的 OpenAI 兼容服务，用来验证真实 SDK 的请求、报错和重试。 */
let server: Server;
let baseUrl = "";
let replies: Reply[] = [];
let seen: Seen[] = [];

const sum = defineTask({
  name: "test_sum",
  task: "goal_clarify",
  version: 3,
  schema: z.object({ total: z.number() }),
  instructions: "求和",
  prompt: (i: { a: number; b: number }) => `${i.a}+${i.b}`,
  timeoutMs: 700,
  mock: (i) => ({ total: i.a + i.b }),
});
const ok: Reply = { status: 200, content: '{"total":3}' };
const text = { jsonMode: "none", vision: false, embedding: false } as const;

beforeAll(async () => {
  gatewayConfig.backoffMs = 0;
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw);
      seen.push({
        model: body.model,
        auth: String(req.headers.authorization),
        format: body.response_format?.type,
        temperature: body.temperature,
        messages: body.messages,
      });
      const reply = replies.shift() ?? ok;
      if (reply.hang) return;
      if (reply.broken) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        return res.end("data: <html>\n\n");
      }
      const usage = reply.chunks
        ? { prompt_tokens: 7, completion_tokens: 3 }
        : { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 };
      const chunks =
        reply.chunks ?? (body.stream && reply.status === 200 ? [reply.content ?? ""] : null);
      if (chunks) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        if (reply.glued) res.write('data: {"choices":[{"delta":{},"index":0}]}\n');
        const event = (delta: object, rest: object = {}) =>
          res.write(
            `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 1, model: body.model, choices: [{ index: 0, delta, finish_reason: null }], ...rest })}\n\n`,
          );
        for (const c of chunks) {
          if (c === null) return setTimeout(() => res.destroy(), 30);
          event({ content: c });
        }
        event({}, { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
        event({}, { choices: [], usage });
        res.end("data: [DONE]\n\n");
        return;
      }
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(
        JSON.stringify(
          reply.status === 200
            ? {
                id: "x",
                object: "chat.completion",
                created: 1,
                model: body.model,
                choices: [
                  {
                    index: 0,
                    finish_reason: "stop",
                    message: { role: "assistant", content: reply.content },
                  },
                ],
                usage,
              }
            : { error: { message: "bad key sk-abcdef1234567890" } },
        ),
      );
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterEach(() => {
  replies = [];
  seen = [];
  clearMocks();
});

afterAll(async () => {
  server.closeAllConnections();
  server.close();
  await closeDb();
});

async function setupUser(modelIds = ["main"], prices = { priceIn: 10, priceOut: 20 }) {
  const userId = await createTestUser("admin");
  const provider = await createProvider(userId, {
    name: "本地",
    protocol: "openai",
    baseUrl,
    apiKey: "sk-secret-key-9876",
    enabled: true,
  });
  const ids: string[] = [];
  for (const modelId of modelIds) {
    const m = await addModel(userId, provider.id, {
      modelId,
      capabilities: text,
      contextWindow: null,
      ...prices,
    });
    ids.push(m.id);
  }
  return { userId, providerId: provider.id, ids };
}

const callsOf = (userId: string) =>
  getDb().select().from(llmCalls).where(eq(llmCalls.userId, userId)).orderBy(llmCalls.createdAt);

describe("Key 安全", () => {
  it("数据库只有密文，设置接口只返回末 4 位", async () => {
    const { userId, providerId } = await setupUser();
    const [row] = await getDb().select().from(llmProviders).where(eq(llmProviders.id, providerId));
    expect(row.apiKeyEnc).not.toContain("secret");
    const settings = await getLlmSettings(userId);
    expect(settings.providers[0].keyLast4).toBe("9876");
    expect(JSON.stringify(settings)).not.toContain("secret");
  });

  it("改接口地址时不能沿用旧 Key", async () => {
    const { userId, providerId } = await setupUser();
    const input = { name: "x", protocol: "openai" as const, enabled: true };
    await expect(
      updateProvider(userId, providerId, { ...input, baseUrl: "http://evil.example/v1" }),
    ).rejects.toThrow("重新填写 Key");
    await updateProvider(userId, providerId, { ...input, baseUrl });
  });

  it("别的用户改不了我的厂商", async () => {
    const { providerId } = await setupUser();
    const other = await createTestUser("admin");
    await expect(
      updateProvider(other, providerId, { name: "x", protocol: "openai", baseUrl, enabled: true }),
    ).rejects.toThrow("不存在");
  });
});

describe("网关", () => {
  it("正常调用：带上 Key，记录用量、费用和提示词版本", async () => {
    const { userId } = await setupUser();
    expect(await runTask(userId, sum, { a: 1, b: 2 })).toEqual({ total: 3 });
    expect(seen[0].auth).toBe("Bearer sk-secret-key-9876");
    const [c] = await callsOf(userId);
    expect(c).toMatchObject({
      status: "ok",
      task: "goal_clarify",
      promptName: "test_sum",
      promptVersion: 3,
      tokensIn: 100,
      tokensOut: 50,
    });
    expect(c.cost).toBeCloseTo((100 * 10 + 50 * 20) / 1e6);
  });

  it("格式错误时把问题发回模型，修正后成功", async () => {
    const { userId } = await setupUser();
    replies = [{ status: 200, content: '{"total":"三"}' }, ok];
    expect(await runTask(userId, sum, { a: 1, b: 2 })).toEqual({ total: 3 });
    expect(seen[1].messages.filter((m) => m.role !== "system").map((m) => m.role)).toEqual([
      "user",
      "assistant",
      "user",
    ]);
    expect((await callsOf(userId)).map((c) => c.status)).toEqual(["invalid_output", "ok"]);
  });

  it("两次修正仍失败则报错，一共请求 3 次", async () => {
    const { userId } = await setupUser();
    replies = Array(3).fill({ status: 200, content: "不是 JSON" });
    await expect(runTask(userId, sum, { a: 1, b: 2 })).rejects.toMatchObject({
      kind: "invalid_output",
    });
    expect(seen).toHaveLength(3);
  });

  it("限流后重试成功", async () => {
    const { userId } = await setupUser();
    replies = [{ status: 429 }, { status: 500 }, ok];
    expect(await runTask(userId, sum, { a: 1, b: 2 })).toEqual({ total: 3 });
    expect(seen).toHaveLength(3);
  });

  it("厂商不接受结构约束时，自动换成更宽松的输出方式", async () => {
    const { userId, ids } = await setupUser();
    await updateModel(userId, ids[0], {
      modelId: "main",
      capabilities: { ...text, jsonMode: "schema" },
      contextWindow: null,
      priceIn: 0,
      priceOut: 0,
    });
    replies = [{ status: 400 }, { status: 400 }, ok];
    expect(await runTask(userId, sum, { a: 1, b: 2 })).toEqual({ total: 3 });
    expect(seen.map((s) => s.format)).toEqual(["json_schema", "json_object", undefined]);
  });

  it("模型不接受温度参数时去掉再试，并记住这个限制", async () => {
    const { userId } = await setupUser();
    replies = [{ status: 400 }, ok, ok];
    const def = { ...sum, temperature: 0 };
    expect(await runTask(userId, def, { a: 1, b: 2 })).toEqual({ total: 3 });
    expect(await runTask(userId, def, { a: 1, b: 2 })).toEqual({ total: 3 });
    expect(seen.map((s) => s.temperature)).toEqual([0, undefined, undefined]);
  });

  it("超时归类为 timeout，并且会重试", async () => {
    const { userId } = await setupUser();
    replies = [{ status: 200, hang: true }, ok];
    expect(await runTask(userId, sum, { a: 1, b: 2 })).toEqual({ total: 3 });
    expect((await callsOf(userId))[0].error).toContain("超时");
  });

  it("Key 无效时不重试，提示看得懂，记录里没有 Key", async () => {
    const { userId } = await setupUser();
    replies = [{ status: 401 }];
    await expect(runTask(userId, sum, { a: 1, b: 2 })).rejects.toThrow("Key 无效");
    expect(seen).toHaveLength(1);
    expect((await callsOf(userId))[0].error).not.toContain("sk-abcdef");
  });

  it("主模型失败时换备用模型", async () => {
    const { userId, ids } = await setupUser(["main", "backup"]);
    await setRoute(userId, {
      scope: "default",
      scopeKey: "",
      modelId: ids[0],
      fallbackModelId: ids[1],
    });
    replies = [{ status: 401 }, ok];
    expect(await runTask(userId, sum, { a: 1, b: 2 })).toEqual({ total: 3 });
    expect(seen.map((s) => s.model)).toEqual(["main", "backup"]);
  });
});

describe("内容检查", () => {
  it("结构正确但内容不能用时，把原因发回模型修正", async () => {
    const { userId } = await setupUser();
    const strict = { ...sum, check: (o: { total: number }) => (o.total < 5 ? "总和太小" : null) };
    replies = [ok, { status: 200, content: '{"total":9}' }];
    expect(await runTask(userId, strict, { a: 1, b: 2 })).toEqual({ total: 9 });
    expect(JSON.stringify(seen[1].messages)).toContain("总和太小");
    expect((await callsOf(userId)).map((c) => c.status)).toEqual(["invalid_output", "ok"]);
  });

  it("出题：全部不合题型才要求修正", () => {
    const input = { type: "fill", maxScore: 5, count: 1, point: { name: "方程" }, materials: [] };
    const demo = questionGenerate.mock({ ...input, existingCount: 0 } as never) as {
      questions: QuestionDraft[];
    };
    const [good] = demo.questions;
    const bad = { ...good, stem: "求 $a$ 的值。", blanks: [] };
    const check = (questions: QuestionDraft[]) =>
      questionGenerate.check!({ questions }, input as never);
    expect(check([good])).toBeNull();
    expect(check([bad, good])).toBeNull();
    expect(check([bad])).toMatch(/填空题.*题干里没有空/);
  });
});

describe("流式对话", () => {
  const chat = defineChat({
    name: "test_chat",
    task: "tutor_chat",
    version: 2,
    instructions: (i: { topic: string }) => `讲${i.topic}`,
    mock: () => "演示",
  });
  const say = [{ role: "user" as const, content: "你好" }];

  it("逐段返回，结束后记录用量", async () => {
    const { userId } = await setupUser();
    replies = [{ status: 429 }, { status: 200, chunks: ["你", "好"] }];
    const parts: string[] = [];
    for await (const p of await streamChat(userId, chat, { topic: "数列" }, say)) parts.push(p);
    expect(parts).toEqual(["你", "好"]);
    expect(JSON.stringify(seen[1].messages[0])).toContain("讲数列");
    const calls = await callsOf(userId);
    expect(calls.map((c) => c.status)).toEqual(["error", "ok"]);
    expect(calls[1]).toMatchObject({ promptVersion: 2, tokensIn: 7, tokensOut: 3 });
  });

  it("中转服务少发空行时也能读；格式完全不对时不重试，直接换备用模型", async () => {
    const { userId, ids } = await setupUser(["main", "backup"]);
    await setRoute(userId, {
      scope: "default",
      scopeKey: "",
      modelId: ids[0],
      fallbackModelId: ids[1],
    });
    const read = async () => {
      let text = "";
      for await (const p of await streamChat(userId, chat, { topic: "x" }, say)) text += p;
      return text;
    };
    replies = [{ status: 200, chunks: ["你", "好"], glued: true }];
    expect(await read()).toBe("你好");
    expect(seen.map((s) => s.model)).toEqual(["main"]);
    seen = [];
    replies = [
      { status: 200, broken: true },
      { status: 200, chunks: ["好"] },
    ];
    expect(await read()).toBe("好");
    expect(seen.map((s) => s.model)).toEqual(["main", "backup"]);
  });

  it("有备用模型时，迟迟不回答就换过去，不在原模型上反复等", async () => {
    const { userId, ids } = await setupUser(["main", "backup"]);
    await setRoute(userId, {
      scope: "default",
      scopeKey: "",
      modelId: ids[0],
      fallbackModelId: ids[1],
    });
    gatewayConfig.firstTokenMs = 100;
    replies = [
      { status: 200, hang: true },
      { status: 200, chunks: ["好"] },
    ];
    const it = await streamChat(userId, chat, { topic: "x" }, say);
    expect((await it.next()).value).toBe("好");
    await it.return();
    expect(seen.map((s) => s.model)).toEqual(["main", "backup"]);
    expect((await callsOf(userId))[0].error).toContain("超时");

    // 结构化任务超时同样直接换；厂商故障只重试一次
    seen = [];
    replies = [{ status: 200, hang: true }, ok];
    await runTask(userId, sum, { a: 1, b: 2 });
    expect(seen.map((s) => s.model)).toEqual(["main", "backup"]);
    seen = [];
    replies = [{ status: 500 }, { status: 500 }, ok];
    await runTask(userId, sum, { a: 1, b: 2 });
    expect(seen.map((s) => s.model)).toEqual(["main", "main", "backup"]);
  });

  it("开始回答前失败换备用模型；都失败时直接抛错", async () => {
    const { userId, ids } = await setupUser(["main", "backup"]);
    await setRoute(userId, {
      scope: "default",
      scopeKey: "",
      modelId: ids[0],
      fallbackModelId: ids[1],
    });
    replies = [{ status: 401 }, { status: 200, chunks: ["好"] }];
    const it = await streamChat(userId, chat, { topic: "x" }, say);
    expect((await it.next()).value).toBe("好");
    await it.return();
    expect(seen.map((s) => s.model)).toEqual(["main", "backup"]);
    replies = [{ status: 401 }, { status: 401 }];
    await expect(streamChat(userId, chat, { topic: "x" }, say)).rejects.toThrow("Key 无效");
  });

  it("中途断开时抛错并记录；提前停止时估算用量", async () => {
    const { userId } = await setupUser();
    replies = [
      { status: 200, chunks: ["一半", null] },
      { status: 200, chunks: ["第一段", "第二段"] },
    ];
    const broken = await streamChat(userId, chat, { topic: "x" }, say);
    expect((await broken.next()).value).toBe("一半");
    await expect(broken.next()).rejects.toThrow();
    const stopped = await streamChat(userId, chat, { topic: "x" }, say);
    await stopped.next();
    await stopped.return();
    const calls = await callsOf(userId);
    expect(calls.map((c) => c.status)).toEqual(["error", "ok"]);
    expect(calls[1].tokensOut).toBeGreaterThan(0);
  });
});

describe("路由", () => {
  it("任务优先于档位，档位优先于默认", async () => {
    const { userId, ids } = await setupUser(["d", "t", "k"]);
    const use = async () => {
      seen = [];
      await runTask(userId, sum, { a: 1, b: 2 });
      return seen[0].model;
    };
    expect(await use()).toBe("d");
    await setRoute(userId, {
      scope: "tier",
      scopeKey: "fast",
      modelId: ids[1],
      fallbackModelId: null,
    });
    expect(await use()).toBe("t");
    await setRoute(userId, {
      scope: "task",
      scopeKey: "goal_clarify",
      modelId: ids[2],
      fallbackModelId: null,
    });
    expect(await use()).toBe("k");
    await setRoute(userId, {
      scope: "task",
      scopeKey: "goal_clarify",
      modelId: null,
      fallbackModelId: null,
    });
    expect(await use()).toBe("t");
  });

  it("没有配置模型时提示去设置", async () => {
    const userId = await createTestUser("admin");
    expect(await getLlmState(userId)).toBe("none");
    await expect(runTask(userId, sum, { a: 1, b: 2 })).rejects.toThrow("设置");
  });
});

describe("预算和用量", () => {
  it("80% 提醒，达到上限后拒绝调用", async () => {
    const { userId } = await setupUser(["main"], { priceIn: 10_000, priceOut: 0 }); // 每次 1 元
    await setBudgets(userId, { day: 1.25, month: null });
    await runTask(userId, sum, { a: 1, b: 2 });
    expect((await getBudgetStatus(userId))[0]).toMatchObject({ level: "warn", limit: 1.25 });
    await runTask(userId, sum, { a: 1, b: 2 });
    await expect(runTask(userId, sum, { a: 1, b: 2 })).rejects.toMatchObject({ kind: "budget" });
    expect(seen).toHaveLength(2);
    const usage = await getUsage(userId);
    expect(usage.byTask).toEqual([
      expect.objectContaining({ key: "goal_clarify", calls: 2, failed: 0, cost: 2 }),
    ]);
    expect(usage.byDay).toHaveLength(1);
  });
});

describe("普通用户", () => {
  it("使用管理员的模型和预算，费用合在一起算，看不到自己的配置", async () => {
    const { ids, userId: admin } = await setupUser(["shared"], { priceIn: 10_000, priceOut: 0 });
    // 普通用户用的是默认管理员的配置，把这份配置挂到默认管理员名下，测完还原
    const move = async (from: string, to: string) => {
      for (const t of [llmProviders, llmModels, llmRoutes, budgets]) {
        await getDb().update(t).set({ userId: to }).where(eq(t.userId, from));
      }
    };
    const user = await createTestUser("user");
    await expect(runTask(user, sum, { a: 1, b: 2 })).rejects.toThrow("联系管理员");
    const { spent } = (await getBudgetStatus(DEFAULT_USER_ID))[0];
    await setBudgets(admin, { day: spent + 1.5, month: null });
    await move(admin, DEFAULT_USER_ID);
    try {
      expect(await getLlmState(user)).toBe("ready");
      await runTask(user, sum, { a: 1, b: 2 });
      expect(seen[0]).toMatchObject({ model: "shared", auth: "Bearer sk-secret-key-9876" });
      expect((await callsOf(user))[0]).toMatchObject({ modelId: ids[0], cost: 1 });
      const other = await createTestUser("user");
      await runTask(other, sum, { a: 1, b: 2 });
      await expect(runTask(other, sum, { a: 1, b: 2 })).rejects.toThrow("联系管理员");
      await expect(runTask(DEFAULT_USER_ID, sum, { a: 1, b: 2 })).rejects.toThrow("调整预算");
      // 别的管理员有自己的配置，不受影响
      expect((await getBudgetStatus(admin))[0].spent).toBe(0);
    } finally {
      await move(DEFAULT_USER_ID, admin);
    }
  });
});

describe("测试连接", () => {
  it("识别模型支持的输出方式", async () => {
    const { userId, ids } = await setupUser();
    const answer = { status: 200, content: '{"answer":"ok"}' };
    replies = [{ status: 200, content: "OK" }, { status: 400 }, answer];
    expect(await testModel(userId, ids[0])).toMatchObject({ ok: true });
    expect(seen.map((s) => s.format)).toEqual([undefined, "json_schema", "json_object"]);
    expect((await getLlmSettings(userId)).models[0].capabilities.jsonMode).toBe("object");
  });

  it("连不上时给出可读的提示", async () => {
    const userId = await createTestUser("admin");
    const p = await createProvider(userId, {
      name: "x",
      protocol: "openai",
      baseUrl: "http://127.0.0.1:9/v1",
      enabled: true,
    });
    const m = await addModel(userId, p.id, {
      modelId: "x",
      capabilities: text,
      contextWindow: null,
      priceIn: 0,
      priceOut: 0,
    });
    expect(await testModel(userId, m.id)).toEqual({
      ok: false,
      message: "连不上模型服务：请检查接口地址和网络",
    });
  });
});

describe("演示模型", () => {
  it("一键启用，不需要 Key；测试可以替换回答", async () => {
    const userId = await createTestUser("admin");
    await enableDemo(userId);
    await enableDemo(userId);
    expect((await getLlmSettings(userId)).providers).toHaveLength(1);
    expect(await getLlmState(userId)).toBe("demo");
    expect(await runTask(userId, sum, { a: 4, b: 5 })).toEqual({ total: 9 });
    setMock("test_sum", () => ({ total: 0 }));
    expect(await runTask(userId, sum, { a: 4, b: 5 })).toEqual({ total: 0 });
  });
});
