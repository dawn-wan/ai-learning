import { isIP } from "node:net";
import { and, asc, count, desc, eq, gte, sql, sum } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  budgets,
  llmCalls,
  llmModels,
  llmProviders,
  llmRoutes,
  PROTOCOLS,
  users,
} from "@/db/schema";
import { decrypt, encrypt } from "@/lib/crypto";
import { isPublicAddress } from "@/lib/public-fetch";
import { AppError, notFound } from "@/lib/errors";
import { probeModel } from "@/llm/gateway";
import { listProviderModels } from "@/llm/list-models";
import { loadModels } from "@/llm/routing";
import { TASKS, TIERS } from "@/llm/task";

export const providerInput = z
  .object({
    name: z.string().trim().min(1, "请填写名称").max(50),
    protocol: z.enum(PROTOCOLS),
    baseUrl: z.union([z.literal(""), z.url("接口地址不是有效的网址")]).default(""),
    /** 不传表示不修改；空字符串表示清除 */
    apiKey: z.string().trim().max(500).optional(),
    enabled: z.boolean().default(true),
  })
  .refine((v) => v.protocol !== "openai" || v.baseUrl, {
    message: "OpenAI 兼容协议必须填写接口地址",
    path: ["baseUrl"],
  });

export const modelInput = z.object({
  modelId: z.string().trim().min(1, "请填写模型 ID").max(200),
  capabilities: z
    .object({
      jsonMode: z.enum(["schema", "object", "none"]).default("none"),
      vision: z.boolean().default(false),
      embedding: z.boolean().default(false),
    })
    .default({ jsonMode: "none", vision: false, embedding: false }),
  contextWindow: z.number().int().positive().nullable().default(null),
  priceIn: z.number().min(0).default(0),
  priceOut: z.number().min(0).default(0),
});

export const routeInput = z
  .object({
    scope: z.enum(["default", "tier", "task"]),
    scopeKey: z.string().default(""),
    /** null 表示删除这条设置 */
    modelId: z.uuid().nullable(),
    fallbackModelId: z.uuid().nullable().default(null),
  })
  .refine(
    (v) =>
      v.scope === "default"
        ? v.scopeKey === ""
        : v.scope === "tier"
          ? v.scopeKey in TIERS
          : v.scopeKey in TASKS,
    { message: "档位或任务名无效", path: ["scopeKey"] },
  );

export const budgetInput = z.object({
  day: z.number().positive().nullable(),
  month: z.number().positive().nullable(),
});

/** 设置页的全部数据。Key 只给末 4 位。 */
export async function getLlmSettings(userId: string) {
  const db = getDb();
  const [providers, models, routes] = await Promise.all([
    db
      .select({
        id: llmProviders.id,
        name: llmProviders.name,
        protocol: llmProviders.protocol,
        baseUrl: llmProviders.baseUrl,
        keyLast4: llmProviders.keyLast4,
        enabled: llmProviders.enabled,
      })
      .from(llmProviders)
      .where(eq(llmProviders.userId, userId))
      .orderBy(asc(llmProviders.createdAt)),
    db
      .select({
        id: llmModels.id,
        providerId: llmModels.providerId,
        modelId: llmModels.modelId,
        capabilities: llmModels.capabilities,
        contextWindow: llmModels.contextWindow,
        priceIn: llmModels.priceIn,
        priceOut: llmModels.priceOut,
        lastTestOk: llmModels.lastTestOk,
        lastTestMessage: llmModels.lastTestMessage,
      })
      .from(llmModels)
      .where(eq(llmModels.userId, userId))
      .orderBy(asc(llmModels.createdAt)),
    db
      .select({
        scope: llmRoutes.scope,
        scopeKey: llmRoutes.scopeKey,
        modelId: llmRoutes.modelId,
        fallbackModelId: llmRoutes.fallbackModelId,
      })
      .from(llmRoutes)
      .where(eq(llmRoutes.userId, userId)),
  ]);
  return { providers, models, routes };
}

/** ready：有默认模型；demo：默认模型是演示模型 */
export async function getLlmState(userId: string): Promise<"none" | "demo" | "ready"> {
  const [row] = await getDb()
    .select({ protocol: llmProviders.protocol })
    .from(llmRoutes)
    .innerJoin(llmModels, eq(llmRoutes.modelId, llmModels.id))
    .innerJoin(llmProviders, eq(llmModels.providerId, llmProviders.id))
    .where(
      and(
        eq(llmRoutes.userId, userId),
        eq(llmRoutes.scope, "default"),
        eq(llmProviders.enabled, true),
      ),
    );
  if (!row) return "none";
  return row.protocol === "mock" ? "demo" : "ready";
}

const keyColumns = (apiKey: string | undefined) =>
  apiKey === undefined
    ? {}
    : apiKey === ""
      ? { apiKeyEnc: null, keyLast4: null }
      : { apiKeyEnc: encrypt(apiKey), keyLast4: apiKey.length >= 12 ? apiKey.slice(-4) : "****" };

/** 普通用户不能填内网地址。域名解析到内网的情况，由发请求时的检查拦住。 */
async function assertBaseUrl(userId: string, baseUrl: string) {
  if (!baseUrl) return;
  const { protocol, hostname } = new URL(baseUrl);
  if (protocol !== "https:" && protocol !== "http:") throw new AppError("接口地址必须以 http 开头");
  const host = hostname.replace(/^\[|\]$/g, "");
  if (
    host !== "localhost" &&
    !host.endsWith(".localhost") &&
    (!isIP(host) || isPublicAddress(host))
  )
    return;
  const [user] = await getDb().select({ role: users.role }).from(users).where(eq(users.id, userId));
  if (user?.role !== "admin") throw new AppError("只有管理员可以使用本机或内网的模型服务");
}

export async function createProvider(userId: string, input: z.infer<typeof providerInput>) {
  await assertBaseUrl(userId, input.baseUrl);
  const { apiKey, ...rest } = input;
  const [row] = await getDb()
    .insert(llmProviders)
    .values({ userId, ...rest, ...keyColumns(apiKey) })
    .returning({ id: llmProviders.id });
  return row;
}

export async function updateProvider(
  userId: string,
  id: string,
  input: z.infer<typeof providerInput>,
) {
  const { apiKey, ...rest } = input;
  const db = getDb();
  const [old] = await db
    .select()
    .from(llmProviders)
    .where(and(eq(llmProviders.id, id), eq(llmProviders.userId, userId)));
  if (!old) throw notFound("厂商");
  if (rest.baseUrl !== old.baseUrl) await assertBaseUrl(userId, rest.baseUrl);
  // 换了地址却沿用旧 Key，等于把 Key 发给新地址，要求重新填写
  if (old.apiKeyEnc && apiKey === undefined && old.baseUrl !== rest.baseUrl) {
    throw new AppError("修改接口地址时，需要重新填写 Key");
  }
  await db
    .update(llmProviders)
    .set({ ...rest, ...keyColumns(apiKey) })
    .where(eq(llmProviders.id, id));
}

export async function deleteProvider(userId: string, id: string) {
  const rows = await getDb()
    .delete(llmProviders)
    .where(and(eq(llmProviders.id, id), eq(llmProviders.userId, userId)))
    .returning({ id: llmProviders.id });
  if (!rows.length) throw notFound("厂商");
}

export async function listAvailableModels(userId: string, providerId: string) {
  const [row] = await getDb()
    .select({ p: llmProviders, role: users.role })
    .from(llmProviders)
    .innerJoin(users, eq(llmProviders.userId, users.id))
    .where(and(eq(llmProviders.id, providerId), eq(llmProviders.userId, userId)));
  if (!row) throw notFound("厂商");
  return listProviderModels({
    protocol: row.p.protocol,
    baseUrl: row.p.baseUrl,
    publicOnly: row.role !== "admin",
    apiKey: row.p.apiKeyEnc ? decrypt(row.p.apiKeyEnc) : null,
  });
}

export async function addModel(
  userId: string,
  providerId: string,
  input: z.infer<typeof modelInput>,
) {
  const db = getDb();
  const [provider] = await db
    .select({ id: llmProviders.id })
    .from(llmProviders)
    .where(and(eq(llmProviders.id, providerId), eq(llmProviders.userId, userId)));
  if (!provider) throw notFound("厂商");
  const [row] = await db
    .insert(llmModels)
    .values({ userId, providerId, ...input })
    .onConflictDoNothing()
    .returning({ id: llmModels.id });
  if (!row) throw new AppError("这个模型已经添加过了");
  // 第一个文本模型自动设为默认，做到「填一个就能用」
  await db
    .insert(llmRoutes)
    .values(
      input.capabilities.embedding
        ? { userId, scope: "task", scopeKey: "embed", modelId: row.id }
        : { userId, scope: "default", modelId: row.id },
    )
    .onConflictDoNothing();
  return row;
}

export async function updateModel(userId: string, id: string, input: z.infer<typeof modelInput>) {
  const rows = await getDb()
    .update(llmModels)
    .set(input)
    .where(and(eq(llmModels.id, id), eq(llmModels.userId, userId)))
    .returning({ id: llmModels.id });
  if (!rows.length) throw notFound("模型");
}

export async function deleteModel(userId: string, id: string) {
  const rows = await getDb()
    .delete(llmModels)
    .where(and(eq(llmModels.id, id), eq(llmModels.userId, userId)))
    .returning({ id: llmModels.id });
  if (!rows.length) throw notFound("模型");
}

export async function testModel(userId: string, id: string) {
  const [model] = await loadModels(userId, [id]);
  if (!model) throw new AppError("模型不存在，或所属厂商已停用", 404);
  const r = await probeModel(userId, model);
  const modeText = { schema: "支持结构化输出", object: "支持 JSON 输出", none: "仅文本" };
  const message = r.ok
    ? `连接正常${model.capabilities.embedding ? "" : `，${modeText[r.jsonMode]}`}`
    : r.message;
  await getDb()
    .update(llmModels)
    .set({
      lastTestOk: r.ok,
      lastTestMessage: message,
      ...(r.ok ? { capabilities: { ...model.capabilities, jsonMode: r.jsonMode } } : {}),
    })
    .where(eq(llmModels.id, id));
  return { ok: r.ok, message };
}

export async function setRoute(userId: string, input: z.infer<typeof routeInput>) {
  const db = getDb();
  const { scope, scopeKey, modelId, fallbackModelId } = input;
  if (!modelId) {
    await db
      .delete(llmRoutes)
      .where(
        and(
          eq(llmRoutes.userId, userId),
          eq(llmRoutes.scope, scope),
          eq(llmRoutes.scopeKey, scopeKey),
        ),
      );
    return;
  }
  const owned = await db
    .select({ id: llmModels.id, capabilities: llmModels.capabilities })
    .from(llmModels)
    .where(eq(llmModels.userId, userId));
  for (const id of [modelId, fallbackModelId]) {
    if (!id) continue;
    const model = owned.find((m) => m.id === id);
    if (!model) throw notFound("模型");
    if (model.capabilities.embedding !== (scopeKey === "embed")) {
      throw new AppError("向量模型只能用于向量任务，文本模型不能用于向量任务");
    }
  }
  await db
    .insert(llmRoutes)
    .values({ userId, scope, scopeKey, modelId, fallbackModelId })
    .onConflictDoUpdate({
      target: [llmRoutes.userId, llmRoutes.scope, llmRoutes.scopeKey],
      set: { modelId, fallbackModelId },
    });
}

/** 一键启用演示模型：不需要 Key，内容是固定样例。 */
export async function enableDemo(userId: string) {
  const db = getDb();
  const [existing] = await db
    .select({ id: llmModels.id })
    .from(llmModels)
    .innerJoin(llmProviders, eq(llmModels.providerId, llmProviders.id))
    .where(and(eq(llmModels.userId, userId), eq(llmProviders.protocol, "mock")));
  let modelId = existing?.id;
  if (!modelId) {
    const provider = await createProvider(userId, {
      name: "演示模型",
      protocol: "mock",
      baseUrl: "",
      enabled: true,
    });
    modelId = (
      await addModel(userId, provider.id, {
        modelId: "demo",
        capabilities: { jsonMode: "schema", vision: false, embedding: false },
        contextWindow: null,
        priceIn: 0,
        priceOut: 0,
      })
    ).id;
  }
  await setRoute(userId, { scope: "default", scopeKey: "", modelId, fallbackModelId: null });
}

export async function setBudgets(userId: string, input: z.infer<typeof budgetInput>) {
  const db = getDb();
  for (const period of ["day", "month"] as const) {
    const limitAmount = input[period];
    if (limitAmount === null) {
      await db.delete(budgets).where(and(eq(budgets.userId, userId), eq(budgets.period, period)));
    } else {
      await db
        .insert(budgets)
        .values({ userId, period, limitAmount })
        .onConflictDoUpdate({ target: [budgets.userId, budgets.period], set: { limitAmount } });
    }
  }
}

/** 最近 30 天的用量：按任务、模型、日期汇总。 */
export async function getUsage(userId: string) {
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  const since = new Date(Date.now() - 30 * 86_400_000);
  const where = and(eq(llmCalls.userId, userId), gte(llmCalls.createdAt, since));
  const day = sql<string>`to_char(${llmCalls.createdAt} at time zone ${user.timezone}, 'YYYY-MM-DD')`;
  const totals = {
    calls: count(),
    failed: sql<number>`count(*) filter (where ${llmCalls.status} <> 'ok')::int`,
    tokensIn: sum(llmCalls.tokensIn).mapWith(Number),
    tokensOut: sum(llmCalls.tokensOut).mapWith(Number),
    cost: sum(llmCalls.cost).mapWith(Number),
  };
  const [byTask, byModel, byDay] = await Promise.all([
    db
      .select({ key: llmCalls.task, ...totals })
      .from(llmCalls)
      .where(where)
      .groupBy(llmCalls.task)
      .orderBy(desc(sum(llmCalls.cost)), desc(count())),
    db
      .select({ key: llmCalls.modelName, ...totals })
      .from(llmCalls)
      .where(where)
      .groupBy(llmCalls.modelName)
      .orderBy(desc(sum(llmCalls.cost)), desc(count())),
    db
      .select({ key: day.as("day"), ...totals })
      .from(llmCalls)
      .where(where)
      .groupBy(sql`1`)
      .orderBy(sql`1 desc`),
  ]);
  return { byTask, byModel, byDay };
}
