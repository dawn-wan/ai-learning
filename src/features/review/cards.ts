import { and, eq } from "drizzle-orm";
import { autoRating, replayReviews, type ReviewLog } from "@/core/review";
import type { Tx } from "@/db";
import { attempts, masteryStates, mistakes, questions, reviewCards } from "@/db/schema";

type Attempt = typeof attempts.$inferSelect;
type Target = { goalId: string; targetType: "kp" | "mistake"; targetId: string };

const whereTarget = (t: Target) =>
  and(
    eq(reviewCards.goalId, t.goalId),
    eq(reviewCards.targetType, t.targetType),
    eq(reviewCards.targetId, t.targetId),
  );

/** 复习练习中的一次作答：写入或更新复习记录，然后重放。 */
export async function recordReview(tx: Tx, a: Attempt, cardId: string, wrong: boolean) {
  const [card] = await tx.select().from(reviewCards).where(eq(reviewCards.id, cardId));
  if (!card) return;
  const [q] = await tx
    .select({ estSeconds: questions.estSeconds })
    .from(questions)
    .where(eq(questions.id, a.questionId));
  const entry: ReviewLog = {
    attemptId: a.id,
    at: a.submittedAt.toISOString(),
    rating: autoRating({
      wrong,
      hintLevel: a.hintLevel,
      durationMs: a.durationMs,
      estSeconds: q.estSeconds,
    }),
  };
  const log = card.log.filter((e) => e.attemptId !== a.id);
  if (!a.voided) log.push(entry);
  log.sort((x, y) => x.at.localeCompare(y.at));
  await tx
    .update(reviewCards)
    .set({ log, ...replayReviews(log) })
    .where(eq(reviewCards.id, cardId));
}

/**
 * 达到掌握或攻克时建卡。如果后来因为改分、作废而不再成立，
 * 并且还没有复习过，就把卡去掉。
 */
async function ensureCard(
  tx: Tx,
  userId: string,
  target: Target,
  qualified: boolean,
  attempt: { id: string; at: Date },
) {
  const [card] = await tx.select().from(reviewCards).where(whereTarget(target));
  if (qualified && !card) {
    const log: ReviewLog[] = [
      { attemptId: attempt.id, rating: "good", at: attempt.at.toISOString() },
    ];
    await tx.insert(reviewCards).values({ userId, ...target, log, ...replayReviews(log) });
  } else if (!qualified && card?.log.length === 1) {
    await tx.delete(reviewCards).where(eq(reviewCards.id, card.id));
  }
}

export async function syncKpCards(tx: Tx, userId: string, a: Attempt, kpIds: string[]) {
  for (const kpId of new Set(kpIds)) {
    const [s] = await tx
      .select({ everMastered: masteryStates.everMastered })
      .from(masteryStates)
      .where(and(eq(masteryStates.goalId, a.goalId), eq(masteryStates.kpId, kpId)));
    await ensureCard(
      tx,
      userId,
      { goalId: a.goalId, targetType: "kp", targetId: kpId },
      s?.everMastered ?? false,
      { id: a.id, at: a.submittedAt },
    );
  }
}

export async function syncMistakeCard(tx: Tx, userId: string, a: Attempt, mistakeId: string) {
  const [m] = await tx
    .select({ status: mistakes.status })
    .from(mistakes)
    .where(eq(mistakes.id, mistakeId));
  if (!m) return;
  await ensureCard(
    tx,
    userId,
    { goalId: a.goalId, targetType: "mistake", targetId: mistakeId },
    m.status === "mastered",
    { id: a.id, at: a.submittedAt },
  );
}
