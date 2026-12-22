import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { attempts, questionReports, questions } from "@/db/schema";
import { enqueueJob } from "@/features/jobs/service";
import { afterGrade } from "@/features/progress/after-grade";
import { AppError, notFound } from "@/lib/errors";
import type { JobContext } from "@/worker/types";
import { verifyOnce } from "./pipeline";

export const reportInput = z.object({
  reason: z.string().trim().min(2, "请说明哪里有问题").max(1000),
});

async function getQuestion(userId: string, id: string) {
  const [q] = await getDb()
    .select()
    .from(questions)
    .where(and(eq(questions.id, id), eq(questions.userId, userId)));
  if (!q) throw notFound("题目");
  return q;
}

export async function reportQuestion(userId: string, id: string, reason: string) {
  const q = await getQuestion(userId, id);
  if (q.verifyStatus === "voided") throw new AppError("这道题已经作废");
  const [row] = await getDb()
    .insert(questionReports)
    .values({ userId, questionId: id, reason })
    .returning({ id: questionReports.id });
  const job = await enqueueJob(userId, "question_recheck", { reportId: row.id }, `recheck:${id}`);
  return { jobId: job.id };
}

/** 作废题目：不再使用，已有的作答不计入统计。 */
export async function voidQuestion(userId: string, id: string) {
  await getQuestion(userId, id);
  const affected = await getDb().transaction(async (tx) => {
    await tx.update(questions).set({ verifyStatus: "voided" }).where(eq(questions.id, id));
    return tx
      .update(attempts)
      .set({ voided: true })
      .where(eq(attempts.questionId, id))
      .returning({ id: attempts.id });
  });
  for (const a of affected) await afterGrade(userId, a.id);
}

/** 用户坚持认为题目有误，直接作废。 */
export async function forceVoid(userId: string, id: string) {
  await voidQuestion(userId, id);
  await getDb()
    .update(questionReports)
    .set({ status: "voided", resolution: "你确认题目有误，已作废。" })
    .where(eq(questionReports.questionId, id));
}

/**
 * 举报后重新校验：一次完全独立，一次带上举报理由。
 * 只要有一次和标准答案不一致就作废，宁可少一道题，也不留有疑问的题。
 */
export async function recheckQuestion({ userId, input, report }: JobContext<"question_recheck">) {
  const db = getDb();
  const [r] = await db
    .select()
    .from(questionReports)
    .where(and(eq(questionReports.id, input.reportId), eq(questionReports.userId, userId)));
  if (!r) throw notFound("举报");
  const q = await getQuestion(userId, r.questionId);
  const resolve = (status: "voided" | "kept", resolution: string) =>
    db.update(questionReports).set({ status, resolution }).where(eq(questionReports.id, r.id));

  let problem = q.type === "writing" ? "写作题没有标准答案可以核对，按你的反馈作废。" : "";
  for (const [i, doubt] of ["", r.reason].entries()) {
    if (problem) break;
    await report(i / 2, `重新解题 ${i + 1} / 2`);
    problem = (await verifyOnce(userId, q.type, q, doubt)) ?? "";
  }
  if (problem) {
    await voidQuestion(userId, q.id);
    await resolve("voided", problem);
    return { status: "voided" };
  }
  await db.update(questions).set({ verifyStatus: "verified" }).where(eq(questions.id, q.id));
  await resolve("kept", "重新解了两次，结果都和标准答案一致。如果仍然认为有误，可以直接作废。");
  return { status: "kept" };
}

export async function latestReport(questionId: string) {
  const [r] = await getDb()
    .select()
    .from(questionReports)
    .where(eq(questionReports.questionId, questionId))
    .orderBy(desc(questionReports.createdAt))
    .limit(1);
  return r ?? null;
}
