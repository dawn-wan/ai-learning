import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { MASTERY, replayMastery, type Evidence } from "@/core/mastery";
import { scoreRate } from "@/core/score";
import { getDb, type Tx } from "@/db";
import { attempts, masteryStates, mistakes, questionKps, questions } from "@/db/schema";

/** 一次作答对某个知识点的影响系数，没有关系时返回 0。 */
export function kpFactor(
  kpId: string,
  kps: { kpId: string; isPrimary: boolean }[],
  located: string | null,
): number {
  if (located === kpId) return 1;
  const link = kps.find((k) => k.kpId === kpId);
  if (!link) return 0;
  if (located) return MASTERY.otherKpWhenLocated;
  return link.isPrimary ? 1 : MASTERY.secondaryKp;
}

/** 重新计算指定知识点的掌握度。作答、改分、作废、改错因后都调用这里。 */
export async function recalcMastery(
  userId: string,
  goalId: string,
  kpIds: string[],
  tx: Tx = getDb(),
) {
  const ids = [...new Set(kpIds)];
  if (!ids.length) return;
  const rows = await tx
    .select({
      id: attempts.id,
      questionId: attempts.questionId,
      score: attempts.score,
      maxScore: attempts.maxScore,
      hintLevel: attempts.hintLevel,
      submittedAt: attempts.submittedAt,
      difficulty: questions.difficulty,
      locatedKp: mistakes.kpId,
    })
    .from(attempts)
    .innerJoin(questions, eq(attempts.questionId, questions.id))
    // 错因分析定位到的知识点；还没分析出错因时不算定位
    .leftJoin(
      mistakes,
      and(eq(mistakes.attemptId, attempts.id), sql`${mistakes.cause} is not null`),
    )
    .where(
      and(
        eq(attempts.goalId, goalId),
        eq(attempts.status, "graded"),
        eq(attempts.voided, false),
        sql`(exists (select 1 from ${questionKps} qk where qk.question_id = ${attempts.questionId}
              and ${inArray(sql`qk.kp_id`, ids)}) or ${inArray(mistakes.kpId, ids)})`,
      ),
    )
    .orderBy(asc(attempts.submittedAt), asc(attempts.id));
  const links = rows.length
    ? await tx
        .select()
        .from(questionKps)
        .where(inArray(questionKps.questionId, [...new Set(rows.map((r) => r.questionId))]))
    : [];

  for (const kpId of ids) {
    const evidence: Evidence[] = [];
    let last: Date | null = null;
    for (const r of rows) {
      const kps = links.filter((l) => l.questionId === r.questionId);
      const factor = kpFactor(kpId, kps, r.locatedKp);
      if (!factor) continue;
      evidence.push({
        rate: scoreRate(r.score!, r.maxScore),
        difficulty: r.difficulty,
        hintLevel: r.hintLevel,
        factor,
      });
      last = r.submittedAt;
    }
    if (!evidence.length) {
      await tx
        .delete(masteryStates)
        .where(and(eq(masteryStates.goalId, goalId), eq(masteryStates.kpId, kpId)));
      continue;
    }
    const value = {
      ...replayMastery(evidence),
      attemptCount: evidence.length,
      lastAttemptAt: last,
    };
    await tx
      .insert(masteryStates)
      .values({ userId, goalId, kpId, ...value })
      .onConflictDoUpdate({
        target: [masteryStates.goalId, masteryStates.kpId],
        set: { ...value, updatedAt: new Date() },
      });
  }
}
