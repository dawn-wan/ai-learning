import {
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { ReviewLog } from "@/core/review";
import type { TaskPayload, TaskType } from "@/features/plan/types";
import { baseColumns } from "../columns";
import { goals } from "./learning";
import { practiceSessions } from "./practice";

/** 复习卡。记忆状态由 log 重放得出。 */
export const reviewCards = pgTable(
  "review_cards",
  {
    ...baseColumns(),
    goalId: uuid("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    targetType: text("target_type").$type<"kp" | "mistake">().notNull(),
    /** 知识点或错题的 id。目标被删时，查询时会自然忽略 */
    targetId: uuid("target_id").notNull(),
    log: jsonb("log").$type<ReviewLog[]>().notNull(),
    stability: doublePrecision("stability").notNull(),
    difficulty: doublePrecision("difficulty").notNull(),
    lastReviewAt: timestamp("last_review_at", { withTimezone: true }).notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("review_cards_target").on(t.goalId, t.targetType, t.targetId),
    index("review_cards_due").on(t.userId, t.dueAt),
  ],
);

export const dailyTasks = pgTable(
  "daily_tasks",
  {
    ...baseColumns(),
    goalId: uuid("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    type: text("type").$type<TaskType>().notNull(),
    payload: jsonb("payload").$type<TaskPayload>().notNull(),
    title: text("title").notNull(),
    /** 为什么安排它 */
    reason: text("reason").notNull(),
    estMinutes: integer("est_minutes").notNull(),
    sort: integer("sort").notNull(),
    /** 开始后对应的练习 */
    sessionId: uuid("session_id").references(() => practiceSessions.id, { onDelete: "set null" }),
  },
  (t) => [index("daily_tasks_goal_date").on(t.goalId, t.date)],
);
