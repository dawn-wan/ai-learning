import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { attempts, practiceSessions, questionKps } from "@/db/schema";
import { requestDiagnosis, syncMistake } from "@/features/mistakes/sync";
import { recalcMastery } from "./mastery";

/**
 * 一次作答的分数确定、改变或作废之后，更新所有由它推导出来的数据。
 * 同一个目标串行执行，避免两次并发重算互相覆盖。
 */
export async function afterGrade(userId: string, attemptId: string) {
  const diagnose = await getDb().transaction(async (tx) => {
    const [row] = await tx
      .select({ attempt: attempts, session: practiceSessions })
      .from(attempts)
      .innerJoin(practiceSessions, eq(attempts.sessionId, practiceSessions.id))
      .where(eq(attempts.id, attemptId));
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${row.attempt.goalId}::text, 0))`,
    );
    const { mistakeId, kpIds } = await syncMistake(tx, userId, row.attempt, row.session);
    const links = await tx
      .select({ kpId: questionKps.kpId })
      .from(questionKps)
      .where(eq(questionKps.questionId, row.attempt.questionId));
    await recalcMastery(userId, row.attempt.goalId, [...links.map((l) => l.kpId), ...kpIds], tx);
    return mistakeId;
  });
  // 事务提交后再入队，否则 worker 可能先于提交读到旧数据
  if (diagnose) await requestDiagnosis(userId, diagnose);
}
