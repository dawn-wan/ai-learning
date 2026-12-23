import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { llmModels, llmProviders, llmRoutes, type RouteParams } from "@/db/schema";
import { decrypt } from "@/lib/crypto";
import type { ResolvedModel } from "./adapters/types";
import { LlmError } from "./errors";
import { configOwner } from "./owner";
import { TASKS, type TaskName } from "./task";

export async function loadModels(userId: string, ids: string[]): Promise<ResolvedModel[]> {
  if (!ids.length) return [];
  const rows = await getDb()
    .select({ m: llmModels, p: llmProviders })
    .from(llmModels)
    .innerJoin(llmProviders, eq(llmModels.providerId, llmProviders.id))
    .where(
      and(eq(llmModels.userId, userId), inArray(llmModels.id, ids), eq(llmProviders.enabled, true)),
    );
  const byId = new Map(
    rows.map(({ m, p }) => [
      m.id,
      {
        id: m.id,
        modelId: m.modelId,
        providerName: p.name,
        protocol: p.protocol,
        baseUrl: p.baseUrl,
        apiKey: p.apiKeyEnc ? decrypt(p.apiKeyEnc) : null,
        capabilities: m.capabilities,
        priceIn: m.priceIn,
        priceOut: m.priceOut,
      } satisfies ResolvedModel,
    ]),
  );
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/**
 * 按「任务 → 档位 → 默认」找到该用的模型，返回依次尝试的列表：首选、它的备用、默认模型。
 * 向量任务只认单独指定的模型，不会落到文本模型上。
 */
export async function resolveModels(
  userId: string,
  task: TaskName,
): Promise<{ models: ResolvedModel[]; params: RouteParams }> {
  const owner = await configOwner(userId);
  const routes = await getDb().select().from(llmRoutes).where(eq(llmRoutes.userId, owner.id));
  const tier = TASKS[task].tier;
  const byTask = routes.find((r) => r.scope === "task" && r.scopeKey === task);
  const byTier = tier && routes.find((r) => r.scope === "tier" && r.scopeKey === tier);
  const byDefault = task === "embed" ? undefined : routes.find((r) => r.scope === "default");
  const chosen = byTask ?? byTier ?? byDefault;
  const ids = [
    chosen?.modelId,
    chosen?.fallbackModelId,
    byDefault?.modelId,
    byDefault?.fallbackModelId,
  ].filter((x): x is string => !!x);
  const models = await loadModels(owner.id, [...new Set(ids)]);
  if (!models.length) {
    throw new LlmError(
      "no_model",
      task === "embed"
        ? "没有配置向量模型"
        : owner.isAdmin
          ? "还没有可用的模型，请先到「设置」里配置默认模型"
          : "还没有可用的模型，请联系管理员配置",
    );
  }
  return { models, params: chosen?.params ?? {} };
}
