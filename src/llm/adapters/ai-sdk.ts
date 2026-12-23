import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { embedMany, Output, streamText } from "ai";
import { publicFetch } from "@/lib/public-fetch";
import { splitDataLines } from "./sse";
import type { GenerateRequest, GenerateResult, ResolvedModel, TextStream } from "./types";

// 只支持 json_object 的模型会触发「不支持结构约束」的提示，网关已自行校验，不需要它
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

const connection = (m: ResolvedModel) => ({
  apiKey: m.apiKey ?? undefined,
  baseURL: m.baseUrl || undefined,
  fetch: m.publicOnly ? publicFetch : undefined,
});

function languageModel(m: ResolvedModel) {
  const options = connection(m);
  switch (m.protocol) {
    case "anthropic":
      return createAnthropic(options)(m.modelId);
    case "google":
      return createGoogle(options)(m.modelId);
    default:
      return createOpenAICompatible({
        ...options,
        name: "custom",
        baseURL: m.baseUrl,
        fetch: async (input, init) => splitDataLines(await (options.fetch ?? fetch)(input, init)),
        // 流式返回时也要带上用量，否则没法统计费用
        includeUsage: true,
        supportsStructuredOutputs: m.capabilities.jsonMode === "schema",
      })(m.modelId);
  }
}

/**
 * 一次性取回完整结果。同样用流式传输：长内容要写一两分钟，
 * 有的中转服务会掐断一直没有数据返回的请求。
 */
export async function generateWithSdk(req: GenerateRequest): Promise<GenerateResult> {
  const it = streamWithSdk(req);
  let text = "";
  for (;;) {
    const r = await it.next();
    if (r.done) return { text, ...r.value };
    text += r.value;
  }
}

export async function* streamWithSdk(req: GenerateRequest, signal?: AbortSignal): TextStream {
  const { jsonMode } = req.model.capabilities;
  const r = streamText({
    model: languageModel(req.model),
    instructions: req.instructions,
    messages: req.messages,
    temperature: req.temperature,
    maxOutputTokens: req.maxOutputTokens,
    // 重试、换模型都由网关统一处理，这样每次调用都有记录
    maxRetries: 0,
    timeout: req.timeoutMs,
    abortSignal: signal,
    // 错误在下面作为流的一部分处理，不需要 SDK 再打印一遍
    onError: () => {},
    // 只用来告诉模型输出 JSON，结果由网关校验
    ...(req.schema && jsonMode !== "none" ? { output: Output.object({ schema: req.schema }) } : {}),
  });
  let usage = { tokensIn: 0, tokensOut: 0 };
  for await (const part of r.stream) {
    if (part.type === "text-delta" && part.text) yield part.text;
    else if (part.type === "error") throw part.error;
    else if (part.type === "abort") throw new DOMException("请求已中断", "AbortError");
    else if (part.type === "finish") {
      usage = {
        tokensIn: part.totalUsage.inputTokens ?? 0,
        tokensOut: part.totalUsage.outputTokens ?? 0,
      };
    }
  }
  return usage;
}

export async function embedWithSdk(m: ResolvedModel, values: string[], timeoutMs: number) {
  const options = connection(m);
  const model =
    m.protocol === "google"
      ? createGoogle(options).embeddingModel(m.modelId)
      : createOpenAICompatible({
          ...options,
          name: "custom",
          baseURL: m.baseUrl,
        }).embeddingModel(m.modelId);
  const r = await embedMany({
    model,
    values,
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(timeoutMs),
  });
  return { embeddings: r.embeddings, tokens: r.usage.tokens ?? 0 };
}
