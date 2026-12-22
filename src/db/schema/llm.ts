import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { baseColumns } from "../columns";

export const PROTOCOLS = ["openai", "anthropic", "google", "mock"] as const;
export type Protocol = (typeof PROTOCOLS)[number];

/** jsonMode：schema=按结构约束输出；object=只保证是 JSON；none=只能靠提示词 */
export type ModelCapabilities = {
  jsonMode: "schema" | "object" | "none";
  vision: boolean;
  embedding: boolean;
};

export const llmProviders = pgTable("llm_providers", {
  ...baseColumns(),
  name: text("name").notNull(),
  protocol: text("protocol").$type<Protocol>().notNull(),
  baseUrl: text("base_url").notNull().default(""),
  apiKeyEnc: text("api_key_enc"),
  keyLast4: text("key_last4"),
  enabled: boolean("enabled").notNull().default(true),
});

export const llmModels = pgTable(
  "llm_models",
  {
    ...baseColumns(),
    providerId: uuid("provider_id")
      .notNull()
      .references(() => llmProviders.id, { onDelete: "cascade" }),
    modelId: text("model_id").notNull(),
    capabilities: jsonb("capabilities").$type<ModelCapabilities>().notNull(),
    contextWindow: integer("context_window"),
    /** 每百万 token 的价格，用户填写，只用来估算费用 */
    priceIn: doublePrecision("price_in").notNull().default(0),
    priceOut: doublePrecision("price_out").notNull().default(0),
    lastTestOk: boolean("last_test_ok"),
    lastTestMessage: text("last_test_message"),
  },
  (t) => [uniqueIndex("llm_models_provider_model").on(t.providerId, t.modelId)],
);

export type RouteScope = "default" | "tier" | "task";
export type RouteParams = { temperature?: number; maxOutputTokens?: number };

export const llmRoutes = pgTable(
  "llm_routes",
  {
    ...baseColumns(),
    scope: text("scope").$type<RouteScope>().notNull(),
    /** default 时为空串；tier 时为档位名；task 时为任务名 */
    scopeKey: text("scope_key").notNull().default(""),
    modelId: uuid("model_id")
      .notNull()
      .references(() => llmModels.id, { onDelete: "cascade" }),
    fallbackModelId: uuid("fallback_model_id").references(() => llmModels.id, {
      onDelete: "set null",
    }),
    params: jsonb("params").$type<RouteParams>().notNull().default({}),
  },
  (t) => [uniqueIndex("llm_routes_scope").on(t.userId, t.scope, t.scopeKey)],
);

export const llmCalls = pgTable(
  "llm_calls",
  {
    ...baseColumns(),
    task: text("task").notNull(),
    promptName: text("prompt_name").notNull(),
    promptVersion: integer("prompt_version").notNull(),
    modelId: uuid("model_id").references(() => llmModels.id, { onDelete: "set null" }),
    modelName: text("model_name").notNull(),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    cost: doublePrecision("cost").notNull().default(0),
    latencyMs: integer("latency_ms").notNull(),
    status: text("status").$type<"ok" | "invalid_output" | "error">().notNull(),
    error: text("error"),
  },
  (t) => [index("llm_calls_user_time").on(t.userId, t.createdAt)],
);

export const budgets = pgTable(
  "budgets",
  {
    ...baseColumns(),
    period: text("period").$type<"day" | "month">().notNull(),
    limitAmount: doublePrecision("limit_amount").notNull(),
  },
  (t) => [uniqueIndex("budgets_user_period").on(t.userId, t.period)],
);
