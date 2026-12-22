import { getDb } from "@/db";
import { users } from "@/db/schema";

/** 每个测试用自己的用户，互不影响。 */
export async function createTestUser(name = "测试用户"): Promise<string> {
  const [row] = await getDb().insert(users).values({ name }).returning({ id: users.id });
  return row.id;
}
