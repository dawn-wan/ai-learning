import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { answerPhotos } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { runTask } from "@/llm/gateway";
import { photoTidy, questionTidy } from "@/llm/tasks/photo";
import { readImage } from "@/ocr/engine";
import type { JobContext } from "@/worker/types";
import { findPhoto } from "./service";

// 单独一个文件：识别引擎只在后台任务进程里加载，不能被网页端引用

/** 识别文字 → 模型整理。每一步的结果都保存，重试时不会重复识别。 */
export async function readPhoto({ userId, input, report }: JobContext<"photo_read">) {
  const { photo, stem } = await findPhoto(userId, input.photoId);
  if (photo.text !== null) return;
  let ocr = photo.ocrText;
  const save = (values: Partial<typeof answerPhotos.$inferInsert>) =>
    getDb().update(answerPhotos).set(values).where(eq(answerPhotos.id, photo.id));
  if (ocr === null) {
    if (!photo.file) throw new AppError("照片已经不在，请重新拍照");
    await report(0.1, "识别文字");
    ocr = (await readImage(photo.file)).slice(0, 10_000);
    await save({ ocrText: ocr, file: null });
  }
  if (!ocr) throw new AppError("照片里没有识别到文字，请拍清楚一些，让字迹占满画面");
  await report(0.6, "整理内容");
  try {
    const r =
      stem === null
        ? await runTask(userId, questionTidy, { ocr })
        : await runTask(userId, photoTidy, { stem, ocr });
    if (!r.text.trim()) throw new AppError("照片里没有找到需要的内容");
    await save({ text: r.text.trim(), doubts: r.doubts.slice(0, 5) });
  } catch {
    // 模型不可用或超出预算时，识别的原文仍然可以用
    await save({ text: ocr, doubts: ["没能自动整理，下面是识别出的原文，请仔细核对"] });
  }
}
