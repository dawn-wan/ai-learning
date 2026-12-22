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
import type { Cause } from "@/core/causes";
import type { Stage, TrainEvent } from "@/core/strengthen";
import { baseColumns } from "../columns";
import { goals, knowledgePoints } from "./learning";
import { attempts } from "./practice";
import { questions } from "./questions";

/** 掌握度。全部由 attempts 重放得出，可以随时删掉重算。 */
export const masteryStates = pgTable(
  "mastery_states",
  {
    ...baseColumns(),
    goalId: uuid("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    kpId: uuid("kp_id")
      .notNull()
      .references(() => knowledgePoints.id, { onDelete: "cascade" }),
    a: doublePrecision("a").notNull(),
    b: doublePrecision("b").notNull(),
    e: doublePrecision("e").notNull(),
    mastery: doublePrecision("mastery").notNull(),
    confidence: doublePrecision("confidence").notNull(),
    everMastered: boolean("ever_mastered").notNull(),
    attemptCount: integer("attempt_count").notNull(),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("mastery_states_goal_kp").on(t.goalId, t.kpId)],
);

export type CauseSource = "option" | "rule" | "model" | "user";

export const mistakes = pgTable(
  "mistakes",
  {
    ...baseColumns(),
    goalId: uuid("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    /** 最近一次做错的作答 */
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => attempts.id, { onDelete: "cascade" }),
    /** 问题所在的知识点，影响掌握度的归因 */
    kpId: uuid("kp_id")
      .notNull()
      .references(() => knowledgePoints.id, { onDelete: "cascade" }),
    /** 为空表示还没有分析出来 */
    cause: text("cause").$type<Cause>(),
    causeSource: text("cause_source").$type<CauseSource>(),
    analysis: text("analysis").notNull().default(""),
    /** 强化过程的全部事件，stage 和 status 由它重放得出 */
    events: jsonb("events").$type<TrainEvent[]>().notNull().default([]),
    stage: text("stage").$type<Stage>().notNull().default("similar"),
    status: text("status").$type<"open" | "training" | "mastered">().notNull().default("open"),
    /** 用户自己加入的题，不是做错产生的 */
    manual: boolean("manual").notNull().default(false),
    wrongAt: timestamp("wrong_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("mistakes_goal_question").on(t.goalId, t.questionId),
    index("mistakes_status").on(t.goalId, t.status),
    index("mistakes_attempt").on(t.attemptId),
  ],
);
