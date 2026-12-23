import { z } from "zod";
import { AppError } from "@/lib/errors";
import { publicFetch } from "@/lib/public-fetch";
import type { ResolvedModel } from "./adapters/types";
import { LlmError, toLlmError } from "./errors";

export type AvailableModel = {
  id: string;
  /** 按名称或厂商说明判断，可能不准，添加时可以改 */
  embedding: boolean;
};
type Connection = Pick<ResolvedModel, "protocol" | "baseUrl" | "publicOnly" | "apiKey">;

const idList = z.object({ data: z.array(z.object({ id: z.string() })) });
const googleList = z.object({
  models: z.array(
    z.object({ name: z.string(), supportedGenerationMethods: z.array(z.string()).default([]) }),
  ),
});
const EMBEDDING = /embed|(^|[/-])(bge|gte|e5|m3e)-/i;

/** 向厂商查询这个 Key 能用的模型。只读接口，不产生费用。 */
export async function listProviderModels(c: Connection): Promise<AvailableModel[]> {
  if (c.protocol === "mock") return [{ id: "demo", embedding: false }];
  const key = c.apiKey ?? "";
  const request = {
    openai: { base: c.baseUrl, query: "", headers: key ? { authorization: `Bearer ${key}` } : {} },
    anthropic: {
      base: c.baseUrl || "https://api.anthropic.com/v1",
      query: "?limit=1000",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
    },
    google: {
      base: c.baseUrl || "https://generativelanguage.googleapis.com/v1beta",
      query: "?pageSize=1000",
      headers: { "x-goog-api-key": key },
    },
  }[c.protocol];

  let body: unknown;
  try {
    const url = `${request.base.replace(/\/+$/, "")}/models${request.query}`;
    const res = await (c.publicOnly ? publicFetch : fetch)(url, {
      headers: request.headers as Record<string, string>,
      // 不跟随重定向，避免把 Key 带到别的地址
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 401 || res.status === 403) {
        throw new LlmError("auth", "模型厂商拒绝了请求：Key 无效，或没有权限");
      }
      if (res.status === 429) throw toLlmError({ statusCode: 429 });
      throw new LlmError("not_found", `这个接口没有返回模型列表（${res.status}）`);
    }
    body = await res.json().catch(() => null);
  } catch (e) {
    throw e instanceof AppError ? e : toLlmError(e);
  }
  const models = parse(c.protocol, body);
  if (!models) throw new LlmError("not_found", "这个接口没有返回模型列表");
  return [...new Map(models.map((m) => [m.id, m])).values()].sort((a, b) =>
    a.id.localeCompare(b.id, "en"),
  );
}

function parse(protocol: Connection["protocol"], body: unknown): AvailableModel[] | null {
  if (protocol === "google") {
    const r = googleList.safeParse(body);
    if (!r.success) return null;
    return r.data.models.flatMap(({ name, supportedGenerationMethods: methods }) => {
      const embedding = methods.includes("embedContent");
      // 只能生成图片、视频等的模型用不上
      if (!embedding && !methods.includes("generateContent")) return [];
      return { id: name.replace(/^models\//, ""), embedding };
    });
  }
  const r = idList.safeParse(body);
  return r.success ? r.data.data.map(({ id }) => ({ id, embedding: EMBEDDING.test(id) })) : null;
}
