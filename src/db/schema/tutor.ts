import { index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { baseColumns } from "../columns";
import { asks } from "./asks";
import { goals, lessons } from "./learning";
import { practiceSessions } from "./practice";
import { questions } from "./questions";

/** 答疑对话。一课一个，一次练习里的一道题一个，或者用户录入的一道题一个。 */
export const tutorThreads = pgTable(
  "tutor_threads",
  {
    ...baseColumns(),
    /** 用户自己录入的题不属于任何目标 */
    goalId: uuid("goal_id").references(() => goals.id, { onDelete: "cascade" }),
    lessonId: uuid("lesson_id").references(() => lessons.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").references(() => practiceSessions.id, { onDelete: "cascade" }),
    questionId: uuid("question_id").references(() => questions.id, { onDelete: "cascade" }),
    askId: uuid("ask_id").references(() => asks.id, { onDelete: "cascade" }),
  },
  (t) => [
    uniqueIndex("tutor_threads_lesson").on(t.lessonId),
    uniqueIndex("tutor_threads_ask").on(t.askId),
    uniqueIndex("tutor_threads_question").on(t.sessionId, t.questionId),
  ],
);

export const tutorMessages = pgTable(
  "tutor_messages",
  {
    ...baseColumns(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => tutorThreads.id, { onDelete: "cascade" }),
    role: text("role").$type<"user" | "assistant">().notNull(),
    content: text("content").notNull(),
  },
  (t) => [index("tutor_messages_thread").on(t.threadId, t.createdAt)],
);
