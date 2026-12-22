import {
  boolean,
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
import type { ExamDraft } from "@/features/exams/types";
import type {
  AttemptStatus,
  GradingItem,
  SessionItem,
  SessionMode,
  StudentAnswer,
} from "@/features/practice/types";
import { baseColumns } from "../columns";
import { examBlueprints } from "./exams";
import { goals, lessons } from "./learning";
import { questions } from "./questions";

export const practiceSessions = pgTable(
  "practice_sessions",
  {
    ...baseColumns(),
    goalId: uuid("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    /** 课后小测对应的课 */
    lessonId: uuid("lesson_id").references(() => lessons.id, { onDelete: "cascade" }),
    mode: text("mode").$type<SessionMode>().notNull(),
    title: text("title").notNull(),
    /** 题目安排。questionId 为空表示还在出题 */
    items: jsonb("items").$type<SessionItem[]>().notNull(),
    /** 每题已经看过几级提示 */
    hints: jsonb("hints").$type<Record<string, number>>().notNull().default({}),
    status: text("status").$type<"preparing" | "active" | "submitted">().notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    /** 以下只用于模考。时长在组卷时从蓝图复制，之后改蓝图不影响这张卷子 */
    blueprintId: uuid("blueprint_id").references(() => examBlueprints.id, { onDelete: "set null" }),
    durationMin: integer("duration_min"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }),
    /** 交卷前的作答，按题目 id 存放。交卷时转成 attempts */
    drafts: jsonb("drafts").$type<Record<string, ExamDraft>>().notNull().default({}),
  },
  (t) => [
    index("practice_sessions_goal").on(t.goalId, t.createdAt),
    index("practice_sessions_lesson").on(t.lessonId),
  ],
);

/** 作答记录：掌握度的唯一数据来源，不删除，只作废。 */
export const attempts = pgTable(
  "attempts",
  {
    ...baseColumns(),
    goalId: uuid("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => practiceSessions.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    answer: jsonb("answer").$type<StudentAnswer>().notNull(),
    status: text("status").$type<AttemptStatus>().notNull(),
    /** 批改完成前为空 */
    score: doublePrecision("score"),
    maxScore: doublePrecision("max_score").notNull(),
    hintLevel: integer("hint_level").notNull().default(0),
    durationMs: integer("duration_ms").notNull(),
    /** 题目作废后，作答不再计入任何统计 */
    voided: boolean("voided").notNull().default(false),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // 同一次练习里一题只能提交一次，重复提交返回已有结果
    uniqueIndex("attempts_session_question").on(t.sessionId, t.questionId),
    index("attempts_goal_time").on(t.goalId, t.submittedAt),
    index("attempts_question").on(t.questionId),
  ],
);

/** 批改记录。重批和手动改分都新增一条，最新的一条生效。 */
export const gradings = pgTable(
  "gradings",
  {
    ...baseColumns(),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    method: text("method").$type<"code" | "model" | "user">().notNull(),
    score: doublePrecision("score").notNull(),
    items: jsonb("items").$type<GradingItem[]>().notNull().default([]),
    comment: text("comment").notNull().default(""),
    /** 批改把握，0～1 */
    confidence: doublePrecision("confidence").notNull(),
    /** 申诉理由 */
    appeal: text("appeal"),
  },
  (t) => [index("gradings_attempt").on(t.attemptId, t.createdAt)],
);

export const questionReports = pgTable(
  "question_reports",
  {
    ...baseColumns(),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    status: text("status").$type<"pending" | "voided" | "kept">().notNull().default("pending"),
    resolution: text("resolution").notNull().default(""),
  },
  (t) => [index("question_reports_question").on(t.questionId, t.createdAt)],
);

/** 考试报告里的点评。其余数字都从作答记录实时算出，不保存。 */
export const examReports = pgTable("exam_reports", {
  ...baseColumns(),
  sessionId: uuid("session_id")
    .notNull()
    .unique()
    .references(() => practiceSessions.id, { onDelete: "cascade" }),
  /** 写点评时的分数，和现在的分数不同说明之后改过分 */
  score: doublePrecision("score").notNull(),
  maxScore: doublePrecision("max_score").notNull(),
  overview: text("overview").notNull(),
  suggestions: jsonb("suggestions").$type<string[]>().notNull(),
  source: text("source").$type<"model" | "stats">().notNull(),
});
