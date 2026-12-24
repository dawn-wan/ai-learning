import { date, integer, jsonb, pgTable, primaryKey, uuid } from "drizzle-orm/pg-core";
import type { GoalSpec } from "@/features/goals/spec";
import type { SyllabusModule } from "@/llm/tasks/syllabus";
import { generationJobs } from "./jobs";
import { goals } from "./learning";
import { users } from "./users";

/** 每个用户只保留最新的大纲，版本变化后旧页面无法确认。 */
export const goalOutlineDrafts = pgTable("goal_outline_drafts", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  revision: uuid("revision").notNull(),
  spec: jsonb("spec").$type<GoalSpec>().notNull(),
  modules: jsonb("modules").$type<SyllabusModule[]>().notNull(),
  goalId: uuid("goal_id").references(() => goals.id, { onDelete: "cascade" }),
  jobId: uuid("job_id").references(() => generationJobs.id, { onDelete: "cascade" }),
});

export const goalOperationDays = pgTable(
  "goal_operation_days",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    used: integer("used").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);
