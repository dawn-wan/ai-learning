import { and, eq, lt } from "drizzle-orm";
import { retrievability } from "@/core/review";
import { getDb } from "@/db";
import { goals, knowledgePoints, mistakes, reviewCards, users } from "@/db/schema";
import { getGoal } from "@/features/goals/service";
import { getMistake, trainingBase, unusedVariants } from "@/features/mistakes/service";
import { pickFromBank } from "@/features/practice/select";
import { createSession } from "@/features/practice/service";
import type { SessionItem } from "@/features/practice/types";
import { loadMastery } from "@/features/progress/queries";
import { AppError } from "@/lib/errors";
import { addDays, localDate, startOfLocalDay } from "@/lib/time";

/** 今天结束的时刻：今天之内到期的都算到期。 */
export async function endOfToday(userId: string, now = new Date()): Promise<Date> {
  const [u] = await getDb().select({ tz: users.timezone }).from(users).where(eq(users.id, userId));
  return startOfLocalDay(u.tz, addDays(localDate(u.tz, now), 1));
}

export type DueCard = {
  id: string;
  targetType: "kp" | "mistake";
  targetId: string;
  name: string;
  retrievability: number;
};

/** 到期的复习卡，保持率低的在前。已经变弱的知识点和正在强化的错题不在这里，它们走强化。 */
export async function dueCards(userId: string, goalId: string, now = new Date()) {
  const db = getDb();
  const end = await endOfToday(userId, now);
  const cards = await db
    .select()
    .from(reviewCards)
    .where(and(eq(reviewCards.goalId, goalId), lt(reviewCards.dueAt, end)));
  if (!cards.length) return [];
  const [mastery, points, wrong] = await Promise.all([
    loadMastery(goalId, end),
    db
      .select({ id: knowledgePoints.id, name: knowledgePoints.name })
      .from(knowledgePoints)
      .innerJoin(goals, eq(goals.syllabusId, knowledgePoints.syllabusId))
      .where(eq(goals.id, goalId)),
    db
      .select({ id: mistakes.id, status: mistakes.status, kpId: mistakes.kpId })
      .from(mistakes)
      .where(eq(mistakes.goalId, goalId)),
  ]);
  const names = new Map(points.map((p) => [p.id, p.name]));
  const list: DueCard[] = [];
  for (const c of cards) {
    const base = {
      id: c.id,
      targetType: c.targetType,
      targetId: c.targetId,
      retrievability: retrievability(c, now),
    };
    if (c.targetType === "kp") {
      const name = names.get(c.targetId);
      if (name && mastery.get(c.targetId)?.status === "due") list.push({ ...base, name });
    } else {
      const m = wrong.find((x) => x.id === c.targetId);
      if (m?.status === "mastered") {
        list.push({ ...base, name: `错题 · ${names.get(m.kpId) ?? ""}` });
      }
    }
  }
  return list.sort((a, b) => a.retrievability - b.retrievability);
}

const MAX_REVIEW = 20;

/** 开始复习。知识点换一道没做过的题，错题用变式题，避免背答案。 */
export async function startReview(userId: string, goalId: string, cardIds?: string[]) {
  await getGoal(userId, goalId);
  const due = (await dueCards(userId, goalId))
    .filter((c) => !cardIds || cardIds.includes(c.id))
    .slice(0, MAX_REVIEW);
  if (!due.length) throw new AppError("现在没有到期的复习");
  const items: SessionItem[] = [];
  for (const [i, c] of due.entries()) {
    if (c.targetType === "kp") {
      items.push({
        kpId: c.targetId,
        type: (["single", "fill", "judge"] as const)[i % 3],
        difficulty: 3,
        questionId: null,
        cardId: c.id,
      });
    } else {
      const m = await getMistake(userId, c.targetId);
      const base = await trainingBase(m, "variant");
      if (!base) continue;
      const [questionId = null] = await unusedVariants(m.questionId, "variant");
      items.push({ ...base, questionId, cardId: c.id });
    }
  }
  return createSession(userId, {
    goalId,
    mode: "review",
    title: `到期复习 · ${items.length} 题`,
    items: await pickFromBank(userId, items, { anyType: true }),
  });
}
