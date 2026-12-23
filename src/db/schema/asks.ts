import { index, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import type { Explanation } from "@/llm/tasks/explain";
import { baseColumns } from "../columns";

/** 解答的可靠程度：独立再解一次，agree 一致，differ 不一致，none 没有可比较的答案或没能复核 */
export type AskCheck = { result: "agree" | "differ" | "none"; other: string };

/** 用户自己录入、让 AI 解答的题目。不属于任何学习目标，也不进题库。 */
export const asks = pgTable(
  "asks",
  {
    ...baseColumns(),
    text: text("text").notNull(),
    /** 解答完成前为空 */
    explanation: jsonb("explanation").$type<Explanation>(),
    check: jsonb("check").$type<AskCheck>(),
  },
  (t) => [index("asks_user_time").on(t.userId, t.createdAt)],
);
