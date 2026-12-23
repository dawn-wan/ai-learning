import { and, count, desc, eq, sql, sum } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { knowledgePoints, questionBatches, questionKps, questions } from "@/db/schema";
import { getGoal } from "@/features/goals/service";
import { enqueueJob } from "@/features/jobs/service";
import { AppError } from "@/lib/errors";
import type { JobContext } from "@/worker/types";
import { assertPoints, generateQuestions } from "./pipeline";
import { QUESTION_TYPE_KEYS } from "./types";

export const generateInput = z.object({
  kpId: z.uuid("请选择知识点"),
  type: z.enum(QUESTION_TYPE_KEYS),
  difficulty: z.number().int().min(1).max(5),
  count: z.number().int().min(1, "至少 1 道").max(20, "一次最多 20 道"),
});

export const questionJobKey = (goalId: string) => `questions:${goalId}`;

export async function requestQuestions(
  userId: string,
  goalId: string,
  input: z.infer<typeof generateInput>,
) {
  const goal = await getGoal(userId, goalId);
  await assertPoints(userId, goal.syllabusId, [input.kpId]);
  const job = await enqueueJob(
    userId,
    "question_generate",
    { goalId, ...input },
    questionJobKey(goalId),
  );
  return { jobId: job.id };
}

export async function generateQuestionsJob({
  userId,
  input,
  report,
}: JobContext<"question_generate">) {
  const { goalId, ...req } = input;
  const goal = await getGoal(userId, goalId);
  await report(0.05, "出题并校验");
  const ids = await generateQuestions(userId, goal.spec, req, (n) =>
    report(0.05 + (0.95 * n) / req.count, `已通过校验 ${n} / ${req.count} 道`),
  );
  if (!ids.length) {
    throw new AppError("生成的题都没有通过校验，可以换一个更强的模型，或查看题库页的淘汰原因");
  }
  return { count: ids.length };
}

export type QuestionRow = typeof questions.$inferSelect;

/** 题库列表。sample 为抽查模式：随机取通过校验的题。 */
export async function listQuestions(syllabusId: string, opts: { kpId?: string; sample?: number }) {
  return getDb()
    .select({
      id: questions.id,
      type: questions.type,
      stem: questions.stem,
      options: questions.options,
      answer: questions.answer,
      steps: questions.steps,
      rubric: questions.rubric,
      refs: questions.refs,
      difficulty: questions.difficulty,
      verifyStatus: questions.verifyStatus,
      variantLevel: questions.variantLevel,
      kpName: knowledgePoints.name,
    })
    .from(questions)
    .innerJoin(
      questionKps,
      and(eq(questionKps.questionId, questions.id), eq(questionKps.isPrimary, true)),
    )
    .innerJoin(knowledgePoints, eq(questionKps.kpId, knowledgePoints.id))
    .where(
      and(
        eq(questions.syllabusId, syllabusId),
        opts.kpId ? eq(questionKps.kpId, opts.kpId) : undefined,
        opts.sample ? eq(questions.verifyStatus, "verified") : undefined,
      ),
    )
    .orderBy(opts.sample ? sql`random()` : desc(questions.createdAt))
    .limit(opts.sample ?? 100);
}

export async function questionStats(syllabusId: string) {
  const db = getDb();
  const [[total], byStatus, rejects] = await Promise.all([
    db
      .select({
        generated: sum(questionBatches.generated).mapWith(Number),
        rejectedFormat: sum(questionBatches.rejectedFormat).mapWith(Number),
        rejectedDuplicate: sum(questionBatches.rejectedDuplicate).mapWith(Number),
        rejectedAnswer: sum(questionBatches.rejectedAnswer).mapWith(Number),
      })
      .from(questionBatches)
      .where(eq(questionBatches.syllabusId, syllabusId)),
    db
      .select({ status: questions.verifyStatus, n: count() })
      .from(questions)
      .where(eq(questions.syllabusId, syllabusId))
      .groupBy(questions.verifyStatus),
    db
      .select({ rejects: questionBatches.rejects })
      .from(questionBatches)
      .where(eq(questionBatches.syllabusId, syllabusId))
      .orderBy(desc(questionBatches.createdAt))
      .limit(20),
  ]);
  const of = (s: string) => byStatus.find((r) => r.status === s)?.n ?? 0;
  return {
    generated: total.generated ?? 0,
    rejectedFormat: total.rejectedFormat ?? 0,
    rejectedDuplicate: total.rejectedDuplicate ?? 0,
    rejectedAnswer: total.rejectedAnswer ?? 0,
    verified: of("verified"),
    doubtful: of("doubtful"),
    voided: of("voided"),
    recentRejects: rejects.flatMap((r) => r.rejects).slice(0, 30),
  };
}
