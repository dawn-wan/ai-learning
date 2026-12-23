import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { answerPhotos, questions } from "@/db/schema";
import { enqueueJob } from "@/features/jobs/service";
import { assertNoExam } from "@/features/exams/guard";
import { AppError, notFound } from "@/lib/errors";
import { ocrReady } from "@/ocr/models";
import { checkPhoto } from "./image";

/** questionId 为空表示拍的是要问的题目，否则是这道题的作答。 */
export async function addPhoto(userId: string, questionId: string | null, file: File) {
  if (!ocrReady()) throw new AppError("拍照答题还没有安装，请运行 npm run ocr:install");
  const data = Buffer.from(await file.arrayBuffer());
  checkPhoto(data);
  const db = getDb();
  if (questionId) {
    const [q] = await db
      .select({ type: questions.type })
      .from(questions)
      .where(and(eq(questions.id, questionId), eq(questions.userId, userId)));
    if (!q) throw notFound("题目");
    if (q.type !== "solve" && q.type !== "writing") throw new AppError("这种题型不需要拍照作答");
  } else {
    await assertNoExam(userId);
  }
  // 识别过的文字已经由用户填进输入框，旧记录没有用了
  await db
    .delete(answerPhotos)
    .where(
      and(
        eq(answerPhotos.userId, userId),
        questionId ? eq(answerPhotos.questionId, questionId) : isNull(answerPhotos.questionId),
        isNull(answerPhotos.file),
      ),
    );
  const [row] = await db
    .insert(answerPhotos)
    .values({ userId, questionId, file: data })
    .returning({ id: answerPhotos.id });
  const job = await enqueueJob(userId, "photo_read", { photoId: row.id }, `photo:${row.id}`);
  return { id: row.id, jobId: job.id };
}

export const findPhoto = async (userId: string, id: string) => {
  const [row] = await getDb()
    .select({ photo: answerPhotos, stem: questions.stem })
    .from(answerPhotos)
    .leftJoin(questions, eq(answerPhotos.questionId, questions.id))
    .where(and(eq(answerPhotos.id, id), eq(answerPhotos.userId, userId)));
  if (!row) throw notFound("照片");
  return row;
};

export async function getPhoto(userId: string, id: string) {
  const { photo } = await findPhoto(userId, id);
  return { id, text: photo.text, doubts: photo.doubts };
}
