import {
  date,
  doublePrecision,
  type AnyPgColumn,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { GoalSpec } from "@/features/goals/spec";
import type { LessonBlock } from "@/features/lessons/blocks";
import { baseColumns } from "../columns";

export const syllabi = pgTable("syllabi", {
  ...baseColumns(),
  subject: text("subject").notNull(),
  title: text("title").notNull(),
  status: text("status").$type<"building" | "ready">().notNull().default("building"),
  version: integer("version").notNull().default(1),
});

export type GoalStatus = "building" | "active" | "archived";

export const goals = pgTable(
  "goals",
  {
    ...baseColumns(),
    syllabusId: uuid("syllabus_id")
      .notNull()
      .references(() => syllabi.id),
    type: text("type").$type<GoalSpec["type"]>().notNull(),
    title: text("title").notNull(),
    spec: jsonb("spec").$type<GoalSpec>().notNull(),
    examDate: date("exam_date"),
    targetScore: doublePrecision("target_score"),
    dailyMinutes: integer("daily_minutes").notNull(),
    status: text("status").$type<GoalStatus>().notNull().default("building"),
  },
  (t) => [index("goals_user").on(t.userId, t.status)],
);

/** official：能在导入的大纲里找到原文；ai_unverified：模型生成，没人核对；user_confirmed：用户核对过 */
export type KpSource = "official" | "ai_unverified" | "user_confirmed";

export const knowledgePoints = pgTable(
  "knowledge_points",
  {
    ...baseColumns(),
    syllabusId: uuid("syllabus_id")
      .notNull()
      .references(() => syllabi.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id").references((): AnyPgColumn => knowledgePoints.id, {
      onDelete: "cascade",
    }),
    level: text("level").$type<"module" | "point">().notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    requirement: text("requirement").notNull().default(""),
    /** 重要程度 1～5，用来在模块内分配权重 */
    importance: integer("importance").notNull().default(3),
    /** 占整个考试的百分比；模块的权重等于其下知识点之和 */
    weight: doublePrecision("weight").notNull().default(0),
    estMinutes: integer("est_minutes").notNull().default(20),
    sort: integer("sort").notNull().default(0),
    source: text("source").$type<KpSource>().notNull().default("ai_unverified"),
    sourceQuote: text("source_quote"),
  },
  (t) => [index("knowledge_points_syllabus").on(t.syllabusId, t.parentId, t.sort)],
);

export const kpEdges = pgTable(
  "kp_edges",
  {
    syllabusId: uuid("syllabus_id")
      .notNull()
      .references(() => syllabi.id, { onDelete: "cascade" }),
    /** 前置知识点 */
    fromKpId: uuid("from_kp_id")
      .notNull()
      .references(() => knowledgePoints.id, { onDelete: "cascade" }),
    toKpId: uuid("to_kp_id")
      .notNull()
      .references(() => knowledgePoints.id, { onDelete: "cascade" }),
    confidence: doublePrecision("confidence").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.fromKpId, t.toKpId] }),
    index("kp_edges_syllabus").on(t.syllabusId),
  ],
);

export const lessons = pgTable(
  "lessons",
  {
    ...baseColumns(),
    goalId: uuid("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    status: text("status").$type<"pending" | "ready">().notNull().default("pending"),
    blocks: jsonb("blocks").$type<LessonBlock[]>().notNull().default([]),
    promptVersion: integer("prompt_version"),
    sort: integer("sort").notNull().default(0),
    estMinutes: integer("est_minutes").notNull().default(20),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [index("lessons_goal").on(t.goalId, t.sort)],
);

export const lessonKps = pgTable(
  "lesson_kps",
  {
    lessonId: uuid("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    kpId: uuid("kp_id")
      .notNull()
      .references(() => knowledgePoints.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.lessonId, t.kpId] }), index("lesson_kps_kp").on(t.kpId)],
);
