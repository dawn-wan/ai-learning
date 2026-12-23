import { getDb } from "@/db";
import { users } from "@/db/schema";

/** 每个测试用自己的用户，互不影响。默认是管理员，这样可以各自配置演示模型；普通用户共用一份配置。 */
export async function createTestUser(role: "admin" | "user" = "admin"): Promise<string> {
  const [row] = await getDb()
    .insert(users)
    .values({ name: "测试用户", role })
    .returning({ id: users.id });
  return row.id;
}
