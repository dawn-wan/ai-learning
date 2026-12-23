import { index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { baseColumns } from "../columns";
import { bytea } from "./materials";
import { questions } from "./questions";

/** 照片的识别过程：作答照片，或用户要问的题目。图片识别后立即删除，只留文字。 */
export const answerPhotos = pgTable(
  "answer_photos",
  {
    ...baseColumns(),
    /** 作答照片对应的题；为空表示拍的是题目本身 */
    questionId: uuid("question_id").references(() => questions.id, { onDelete: "cascade" }),
    file: bytea("file"),
    /** 图片识别出的原文 */
    ocrText: text("ocr_text"),
    /** 模型整理后的文字，等用户核对。整理失败时和原文相同 */
    text: text("text"),
    /** 需要用户重点核对的地方 */
    doubts: jsonb("doubts").$type<string[]>().notNull().default([]),
  },
  (t) => [index("answer_photos_question").on(t.userId, t.questionId)],
);
