import { and, desc, eq } from "drizzle-orm";
import { knownPoints } from "@/core/placement";
import { getDb, type Tx } from "@/db";
import { attempts, practiceSessions } from "@/db/schema";
import { isWrong } from "@/features/mistakes/sync";
import type { KpMastery } from "@/features/progress/queries";

/** 掌握度低于这个值，说明摸底之后又做错了，不再当作已经会 */
const STILL_KNOWN = 0.6;

/**
 * 最近一次交了的摸底说明了什么：哪些知识点已经会、哪些没做对。
 * 每次从作答记录算出，题目作废、改分或之后做错都会跟着变。没有摸底过返回 null。
 */
export async function loadPlacementOutcome(
  goalId: string,
  edges: { from: string; to: string }[],
  mastery: Map<string, KpMastery>,
  tx: Tx = getDb(),
) {
  const [session] = await tx
    .select()
    .from(practiceSessions)
    .where(
      and(
        eq(practiceSessions.goalId, goalId),
        eq(practiceSessions.mode, "placement"),
        eq(practiceSessions.status, "submitted"),
      ),
    )
    .orderBy(desc(practiceSessions.submittedAt))
    .limit(1);
  if (!session) return null;
  const done = await tx
    .select()
    .from(attempts)
    .where(and(eq(attempts.sessionId, session.id), eq(attempts.voided, false)));
  const probes = session.items.flatMap((i) => {
    const a = done.find((x) => x.questionId === i.questionId);
    return a ? [{ kpId: i.kpId, difficulty: i.difficulty, correct: !isWrong(a) }] : [];
  });
  const known = knownPoints(edges, probes);
  for (const id of known) if ((mastery.get(id)?.mastery ?? 1) < STILL_KNOWN) known.delete(id);
  return {
    submittedAt: session.submittedAt!,
    known,
    missed: new Set(probes.filter((p) => !p.correct).map((p) => p.kpId)),
  };
}
export type PlacementOutcome = Awaited<ReturnType<typeof loadPlacementOutcome>>;

/** 摸底后这一课怎么学：知识点都会的可以跳过，有没做对的优先学。 */
export function lessonAdvice(
  lesson: { completedAt: Date | null; kpIds: string[] },
  outcome: PlacementOutcome,
): "skip" | "focus" | null {
  if (!outcome || lesson.completedAt || !lesson.kpIds.length) return null;
  if (lesson.kpIds.every((id) => outcome.known.has(id))) return "skip";
  return lesson.kpIds.some((id) => outcome.missed.has(id)) ? "focus" : null;
}
