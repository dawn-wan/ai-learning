import { eq } from "drizzle-orm";
import { kpStatus, type KpStatus } from "@/core/mastery";
import { getDb } from "@/db";
import { masteryStates } from "@/db/schema";

export type KpMastery = typeof masteryStates.$inferSelect & { status: KpStatus };

/** 一个目标下所有有作答的知识点的掌握度。没有记录的知识点是「未知」。 */
export async function loadMastery(goalId: string): Promise<Map<string, KpMastery>> {
  const rows = await getDb().select().from(masteryStates).where(eq(masteryStates.goalId, goalId));
  return new Map(rows.map((r) => [r.kpId, { ...r, status: kpStatus(r, false) }]));
}
