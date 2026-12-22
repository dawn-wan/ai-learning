import { sql } from "drizzle-orm";
import { doublePrecision, index, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { baseColumns } from "../columns";

export type JobStatus = "queued" | "running" | "succeeded" | "failed";

/** 给页面看的任务状态。排队、抢占和崩溃恢复由 pg-boss 负责。 */
export const generationJobs = pgTable(
  "generation_jobs",
  {
    ...baseColumns(),
    type: text("type").notNull(),
    status: text("status").$type<JobStatus>().notNull().default("queued"),
    progress: doublePrecision("progress").notNull().default(0),
    stage: text("stage").notNull().default(""),
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    output: jsonb("output").$type<Record<string, unknown>>(),
    error: text("error"),
    /** 同一件事同时只允许一个未完成的任务 */
    dedupeKey: text("dedupe_key"),
  },
  (t) => [
    index("generation_jobs_user_time").on(t.userId, t.createdAt),
    uniqueIndex("generation_jobs_active_key")
      .on(t.userId, t.dedupeKey)
      .where(sql`${t.status} in ('queued', 'running') and ${t.dedupeKey} is not null`),
  ],
);
