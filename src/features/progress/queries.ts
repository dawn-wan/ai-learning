import { and, eq } from "drizzle-orm";
import { kpStatus, type KpStatus } from "@/core/mastery";
import { retrievability } from "@/core/review";
import { getDb } from "@/db";
import { masteryStates, reviewCards } from "@/db/schema";

export type KpMastery = typeof masteryStates.$inferSelect & {
  status: KpStatus;
  /** 记忆保持率，没有复习卡时为 1 */
  retrievability: number;
};

/** 一个目标下所有有作答的知识点的掌握度。没有记录的知识点是「未知」。 */
export async function loadMastery(
  goalId: string,
  now = new Date(),
): Promise<Map<string, KpMastery>> {
  const rows = await getDb()
    .select({ state: masteryStates, card: reviewCards })
    .from(masteryStates)
    .leftJoin(
      reviewCards,
      and(
        eq(reviewCards.goalId, masteryStates.goalId),
        eq(reviewCards.targetType, "kp"),
        eq(reviewCards.targetId, masteryStates.kpId),
      ),
    )
    .where(eq(masteryStates.goalId, goalId));
  return new Map(
    rows.map(({ state, card }) => [
      state.kpId,
      {
        ...state,
        status: kpStatus(state, !!card && card.dueAt <= now),
        retrievability: card ? retrievability(card, now) : 1,
      },
    ]),
  );
}
