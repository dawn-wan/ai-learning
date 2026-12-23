import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { asks, generationJobs, type AskCheck } from "@/db/schema";
import { assertNoExam } from "@/features/exams/guard";
import { enqueueJob } from "@/features/jobs/service";
import { answersMatch } from "@/features/questions/match";
import { notFound } from "@/lib/errors";
import { runTask } from "@/llm/gateway";
import { questionExplain } from "@/llm/tasks/explain";
import { questionSolve } from "@/llm/tasks/question";
import type { JobContext } from "@/worker/types";

export const MAX_ASK = 4000;
export const askQuestionInput = z.object({
  text: z.string().trim().min(2, "请输入题目").max(MAX_ASK, `内容太长，请控制在 ${MAX_ASK} 字以内`),
});
const LIST = 50;
const jobKey = (id: string) => `ask:${id}`;

export async function createAsk(userId: string, { text }: z.infer<typeof askQuestionInput>) {
  await assertNoExam(userId);
  const [row] = await getDb().insert(asks).values({ userId, text }).returning({ id: asks.id });
  await enqueueJob(userId, "ask_explain", { askId: row.id }, jobKey(row.id));
  return row;
}

export async function findAsk(userId: string, id: string) {
  const [row] = await getDb()
    .select()
    .from(asks)
    .where(and(eq(asks.id, id), eq(asks.userId, userId)));
  if (!row) throw notFound("题目");
  return row;
}

/** 题目和解答。还没解答完时带上任务 id，失败的也带，页面上可以重试。 */
export async function getAsk(userId: string, id: string) {
  const ask = await findAsk(userId, id);
  if (ask.explanation) return { ...ask, jobId: null };
  const [job] = await getDb()
    .select({ id: generationJobs.id })
    .from(generationJobs)
    .where(and(eq(generationJobs.userId, userId), eq(generationJobs.dedupeKey, jobKey(id))))
    .orderBy(desc(generationJobs.createdAt))
    .limit(1);
  return { ...ask, jobId: job?.id ?? null };
}

export function listAsks(userId: string) {
  return getDb()
    .select()
    .from(asks)
    .where(eq(asks.userId, userId))
    .orderBy(desc(asks.createdAt))
    .limit(LIST);
}

export async function deleteAsk(userId: string, id: string) {
  await findAsk(userId, id);
  await getDb().delete(asks).where(eq(asks.id, id));
}

/**
 * 解答题目。同时让模型不看解答独立再解一次，答案对不上就提醒用户，
 * 因为用户自己录入的题没有标准答案可以核对。
 */
export async function explainAsk({ userId, input, report }: JobContext<"ask_explain">) {
  const ask = await findAsk(userId, input.askId);
  if (ask.explanation) return;
  await report(0.2, "解题并复核");
  const { text } = ask;
  const [explanation, second] = await Promise.all([
    runTask(userId, questionExplain, { text }),
    runTask(userId, questionSolve, {
      type: "solve",
      stem: text,
      options: [],
      blankCount: 0,
      doubt: "",
    }).catch(() => null),
  ]);
  let check: AskCheck = { result: "none", other: "" };
  const other = second?.answerable ? second.finalAnswer.trim() : "";
  if (!explanation.reject && !explanation.open && explanation.answer.trim() && other) {
    await report(0.8, "核对答案");
    // 复核失败不影响解答本身
    const equal = await answersMatch(userId, text, [explanation.answer], other).then(
      (r) => r.equal,
      () => null,
    );
    if (equal !== null) check = { result: equal ? "agree" : "differ", other };
  }
  await getDb().update(asks).set({ explanation, check }).where(eq(asks.id, ask.id));
}
