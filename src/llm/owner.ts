import { eq, inArray, or, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { DEFAULT_USER_ID } from "@/db/default-user";
import { llmCalls, users } from "@/db/schema";

/**
 * 模型、路由和预算只由管理员配置，所有人共用。
 * 返回这个用户实际使用谁的配置：管理员用自己的，其他人用默认管理员的。
 */
export async function configOwner(userId: string): Promise<{ id: string; isAdmin: boolean }> {
  const [user] = await getDb().select({ role: users.role }).from(users).where(eq(users.id, userId));
  const isAdmin = user?.role === "admin";
  return { id: isAdmin ? userId : DEFAULT_USER_ID, isAdmin };
}

/** 费用算在这份配置上的全部调用：管理员自己的，加上使用默认配置的普通用户的。 */
export function callsBilledTo(ownerId: string): SQL | undefined {
  if (ownerId !== DEFAULT_USER_ID) return eq(llmCalls.userId, ownerId);
  return or(
    eq(llmCalls.userId, ownerId),
    inArray(
      llmCalls.userId,
      getDb().select({ id: users.id }).from(users).where(eq(users.role, "user")),
    ),
  );
}
