import { and, eq, gte, sum } from "drizzle-orm";
import { getDb } from "@/db";
import { budgets, llmCalls, users } from "@/db/schema";
import { localDate, startOfLocalDay } from "@/lib/time";
import { LlmError } from "./errors";
import { callsBilledTo, configOwner } from "./owner";

export type BudgetStatus = {
  period: "day" | "month";
  limit: number | null;
  spent: number;
  level: "ok" | "warn" | "exceeded";
};

/** 预算由管理员设置，全站共用一份。 */
export async function getBudgetStatus(userId: string): Promise<BudgetStatus[]> {
  const db = getDb();
  const [user] = await db.select({ tz: users.timezone }).from(users).where(eq(users.id, userId));
  const today = localDate(user.tz);
  const owner = await configOwner(userId);
  const limits = await db.select().from(budgets).where(eq(budgets.userId, owner.id));
  const starts = {
    day: startOfLocalDay(user.tz, today),
    month: startOfLocalDay(user.tz, `${today.slice(0, 7)}-01`),
  };
  return Promise.all(
    (["day", "month"] as const).map(async (period) => {
      const [row] = await db
        .select({ total: sum(llmCalls.cost) })
        .from(llmCalls)
        .where(and(callsBilledTo(owner.id), gte(llmCalls.createdAt, starts[period])));
      const spent = Number(row.total ?? 0);
      const limit = limits.find((b) => b.period === period)?.limitAmount ?? null;
      const level =
        limit === null || spent < limit * 0.8 ? "ok" : spent < limit ? "warn" : "exceeded";
      return { period, limit, spent, level } as const;
    }),
  );
}

export async function assertBudget(userId: string) {
  const over = (await getBudgetStatus(userId)).find((s) => s.level === "exceeded");
  if (over) {
    const name = over.period === "day" ? "今日" : "本月";
    throw new LlmError(
      "budget",
      `${name}模型费用已达上限（${over.limit} 元）。做题和复习不受影响，需要继续生成内容请${(await configOwner(userId)).isAdmin ? "到「设置 → 用量」调整预算" : "联系管理员"}`,
    );
  }
}
