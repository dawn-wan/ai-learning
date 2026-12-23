import {
  boolean,
  doublePrecision,
  type AnyPgColumn,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import type { MaterialRef } from "@/features/materials/types";
import type {
  QuestionAnswer,
  QuestionOption,
  QuestionType,
  RubricItem,
  VariantLevel,
  VerifyStatus,
} from "@/features/questions/types";
import { baseColumns } from "../columns";
import { knowledgePoints, syllabi } from "./learning";

export const questions = pgTable(
  "questions",
  {
    ...baseColumns(),
    syllabusId: uuid("syllabus_id")
      .notNull()
      .references(() => syllabi.id, { onDelete: "cascade" }),
    type: text("type").$type<QuestionType>().notNull(),
    stem: text("stem").notNull(),
    options: jsonb("options").$type<QuestionOption[]>().notNull().default([]),
    answer: jsonb("answer").$type<QuestionAnswer>().notNull(),
    /** 分步解析 */
    steps: jsonb("steps").$type<string[]>().notNull(),
    /** 一级提示（思路方向）和二级提示（关键步骤） */
    hints: jsonb("hints").$type<string[]>().notNull(),
    rubric: jsonb("rubric").$type<RubricItem[]>().notNull().default([]),
    maxScore: doublePrecision("max_score").notNull(),
    difficulty: integer("difficulty").notNull(),
    estSeconds: integer("est_seconds").notNull(),
    verifyStatus: text("verify_status").$type<VerifyStatus>().notNull(),
    variantOf: uuid("variant_of").references((): AnyPgColumn => questions.id, {
      onDelete: "set null",
    }),
    variantLevel: text("variant_level").$type<VariantLevel>(),
    embedding: real("embedding").array(),
    /** 向量只能和同一个模型算出来的比较 */
    embeddingModelId: uuid("embedding_model_id"),
    promptVersion: integer("prompt_version").notNull(),
    /** 出题时参考的资料 */
    refs: jsonb("refs").$type<MaterialRef[]>().notNull().default([]),
  },
  (t) => [
    index("questions_syllabus").on(t.syllabusId, t.verifyStatus),
    index("questions_variant").on(t.variantOf, t.variantLevel),
  ],
);

export const questionKps = pgTable(
  "question_kps",
  {
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    kpId: uuid("kp_id")
      .notNull()
      .references(() => knowledgePoints.id, { onDelete: "cascade" }),
    isPrimary: boolean("is_primary").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.questionId, t.kpId] }),
    index("question_kps_kp").on(t.kpId, t.questionId),
  ],
);

/** 每次出题的统计：各环节淘汰了多少，用来判断提示词和模型的质量。 */
export const questionBatches = pgTable(
  "question_batches",
  {
    ...baseColumns(),
    syllabusId: uuid("syllabus_id")
      .notNull()
      .references(() => syllabi.id, { onDelete: "cascade" }),
    kpId: uuid("kp_id")
      .notNull()
      .references(() => knowledgePoints.id, { onDelete: "cascade" }),
    type: text("type").$type<QuestionType>().notNull(),
    difficulty: integer("difficulty").notNull(),
    requested: integer("requested").notNull(),
    generated: integer("generated").notNull().default(0),
    rejectedFormat: integer("rejected_format").notNull().default(0),
    rejectedDuplicate: integer("rejected_duplicate").notNull().default(0),
    rejectedAnswer: integer("rejected_answer").notNull().default(0),
    doubtful: integer("doubtful").notNull().default(0),
    verified: integer("verified").notNull().default(0),
    /** 被淘汰的题和原因，便于改进提示词 */
    rejects: jsonb("rejects").$type<{ stem: string; reason: string }[]>().notNull().default([]),
  },
  (t) => [index("question_batches_syllabus").on(t.syllabusId, t.createdAt)],
);
