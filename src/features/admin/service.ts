import { and, count, desc, eq, gte, max, ne, sum } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  attempts,
  goals,
  knowledgePoints,
  llmCalls,
  mistakes,
  practiceSessions,
  questions,
  users,
} from "@/db/schema";
import { assertAdmin } from "@/features/auth/service";
import { isWrong, studentAnswerText } from "@/features/mistakes/sync";
import { answerText } from "@/features/questions/rules";
import { notFound } from "@/lib/errors";

const RECENT = 30;

/** 管理员看的用户列表，带上学习概况和最近 30 天的模型费用。 */
export async function listUserStats(adminId: string) {
  await assertAdmin(adminId);
  const db = getDb();
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [list, goalRows, attemptRows, costRows] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        role: users.role,
        createdAt: users.createdAt,
        maxGoals: users.maxGoals,
        dailyGoalOperations: users.dailyGoalOperations,
      })
      .from(users)
      .orderBy(users.createdAt),
    db
      .select({ userId: goals.userId, n: count() })
      .from(goals)
      .where(ne(goals.status, "archived"))
      .groupBy(goals.userId),
    db
      .select({ userId: attempts.userId, n: count(), last: max(attempts.submittedAt) })
      .from(attempts)
      .where(eq(attempts.voided, false))
      .groupBy(attempts.userId),
    db
      .select({ userId: llmCalls.userId, cost: sum(llmCalls.cost).mapWith(Number) })
      .from(llmCalls)
      .where(gte(llmCalls.createdAt, since))
      .groupBy(llmCalls.userId),
  ]);
  return list.map((u) => {
    const answered = attemptRows.find((a) => a.userId === u.id);
    return {
      ...u,
      goals: goalRows.find((g) => g.userId === u.id)?.n ?? 0,
      answered: answered?.n ?? 0,
      lastAnswerAt: answered?.last ?? null,
      cost: costRows.find((c) => c.userId === u.id)?.cost ?? 0,
    };
  });
}
export type UserStats = Awaited<ReturnType<typeof listUserStats>>[number];

export const goalLimitsInput = z.object({
  maxGoals: z.int32().min(0),
  dailyGoalOperations: z.int32().min(0),
});

export async function setUserGoalLimits(
  adminId: string,
  userId: string,
  limits: z.infer<typeof goalLimitsInput>,
) {
  await assertAdmin(adminId);
  const [user] = await getDb()
    .update(users)
    .set(limits)
    .where(eq(users.id, userId))
    .returning({ id: users.id });
  if (!user) throw notFound("用户");
}

export async function getUserForAdmin(adminId: string, id: string) {
  await assertAdmin(adminId);
  const [user] = await getDb()
    .select({ id: users.id, name: users.name, role: users.role, createdAt: users.createdAt })
    .from(users)
    .where(eq(users.id, id));
  if (!user) throw notFound("用户");
  return user;
}

/** 某个用户在一个目标下最近的作答和没攻克的错题。只读。 */
export async function getUserActivity(adminId: string, userId: string, goalId: string) {
  await assertAdmin(adminId);
  const db = getDb();
  const [answers, wrong] = await Promise.all([
    db
      .select({ attempt: attempts, question: questions, session: practiceSessions.title })
      .from(attempts)
      .innerJoin(questions, eq(attempts.questionId, questions.id))
      .innerJoin(practiceSessions, eq(attempts.sessionId, practiceSessions.id))
      .where(and(eq(attempts.userId, userId), eq(attempts.goalId, goalId)))
      .orderBy(desc(attempts.submittedAt))
      .limit(RECENT),
    db
      .select({
        id: mistakes.id,
        cause: mistakes.cause,
        analysis: mistakes.analysis,
        point: knowledgePoints.name,
        stem: questions.stem,
      })
      .from(mistakes)
      .innerJoin(questions, eq(mistakes.questionId, questions.id))
      .innerJoin(knowledgePoints, eq(mistakes.kpId, knowledgePoints.id))
      .where(
        and(
          eq(mistakes.userId, userId),
          eq(mistakes.goalId, goalId),
          ne(mistakes.status, "mastered"),
        ),
      )
      .orderBy(desc(mistakes.wrongAt))
      .limit(RECENT),
  ]);
  return {
    answers: answers.map(({ attempt: a, question: q, session }) => ({
      id: a.id,
      session,
      stem: q.stem,
      answer: studentAnswerText(a.answer, q),
      expected: answerText(q.answer),
      score: a.score,
      maxScore: a.maxScore,
      state: a.voided
        ? ("voided" as const)
        : a.status !== "graded"
          ? ("grading" as const)
          : isWrong(a)
            ? ("wrong" as const)
            : ("right" as const),
      at: a.submittedAt,
    })),
    mistakes: wrong,
  };
}
