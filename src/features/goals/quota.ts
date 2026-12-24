import { and, count, eq, sql } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { goalOperationDays, goals, users } from "@/db/schema";
import { AppError, notFound } from "@/lib/errors";
import { localDate } from "@/lib/time";

const quotaUser = (db: Tx, userId: string) =>
  db
    .select({
      id: users.id,
      timezone: users.timezone,
      maxGoals: users.maxGoals,
      dailyGoalOperations: users.dailyGoalOperations,
    })
    .from(users)
    .where(eq(users.id, userId));

type QuotaUser = Awaited<ReturnType<typeof quotaUser>>[number];

/** 目标写入和额度调整通过同一用户行串行化。 */
export async function lockGoalUser(db: Tx, userId: string): Promise<QuotaUser> {
  const [user] = await quotaUser(db, userId).for("no key update");
  if (!user) throw notFound("用户");
  return user;
}

async function goalQuota(db: Tx, user: QuotaUser) {
  const day = localDate(user.timezone);
  const [{ total }] = await db
    .select({ total: count() })
    .from(goals)
    .where(eq(goals.userId, user.id));
  const [usage] = await db
    .select({ used: goalOperationDays.used })
    .from(goalOperationDays)
    .where(and(eq(goalOperationDays.userId, user.id), eq(goalOperationDays.day, day)));
  return {
    day,
    total,
    maxGoals: user.maxGoals,
    dailyGoalOperations: user.dailyGoalOperations,
    remaining: Math.max(0, user.dailyGoalOperations - (usage?.used ?? 0)),
  };
}

export async function getGoalQuota(userId: string) {
  const db = getDb();
  const [user] = await quotaUser(db, userId);
  if (!user) throw notFound("用户");
  return goalQuota(db, user);
}

export function goalQuotaError(quota: Awaited<ReturnType<typeof getGoalQuota>>, create: boolean) {
  if (!quota.remaining) {
    return new AppError(
      `今天的目标操作额度已用完（每天 ${quota.dailyGoalOperations} 次）。`,
      429,
      "goal_daily_limit",
    );
  }
  if (create && quota.total >= quota.maxGoals) {
    return new AppError(
      `最多可保留 ${quota.maxGoals} 个目标，已归档的目标也计入上限。`,
      409,
      "goal_count_limit",
    );
  }
}

export async function checkGoalQuota(userId: string, create: boolean) {
  const error = goalQuotaError(await getGoalQuota(userId), create);
  if (error) throw error;
}

/** 在持有用户行锁的同一事务中记账，写入失败时一起回滚。 */
export async function recordGoalOperation(db: Tx, user: QuotaUser, create = false) {
  const quota = await goalQuota(db, user);
  const error = goalQuotaError(quota, create);
  if (error) throw error;
  await db
    .insert(goalOperationDays)
    .values({ userId: user.id, day: quota.day, used: 1 })
    .onConflictDoUpdate({
      target: [goalOperationDays.userId, goalOperationDays.day],
      set: { used: sql`${goalOperationDays.used} + 1` },
    });
}
