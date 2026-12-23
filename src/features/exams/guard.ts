import { and, eq, isNotNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { practiceSessions } from "@/db/schema";
import { AppError } from "@/lib/errors";

/** 模考进行中，任何地方都不能用答疑和解题，否则可以到别的页面问考题。 */
export async function assertNoExam(userId: string) {
  const [exam] = await getDb()
    .select({ id: practiceSessions.id })
    .from(practiceSessions)
    .where(
      and(
        eq(practiceSessions.userId, userId),
        eq(practiceSessions.mode, "exam"),
        eq(practiceSessions.status, "active"),
        isNotNull(practiceSessions.startedAt),
        sql`${practiceSessions.deadlineAt} > now()`,
      ),
    )
    .limit(1);
  if (exam) throw new AppError("模考进行中，交卷后才能使用答疑和解题", 409);
}
