import { eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/db";
import { DEFAULT_USER_ID } from "../src/db/default-user";
import { authSessions, users } from "../src/db/schema";

/** 忘记管理员密码时使用：清掉密码和登录状态，下次打开网页重新设置。学习数据不受影响。 */
await getDb().transaction(async (tx) => {
  await tx.update(users).set({ passwordHash: null }).where(eq(users.id, DEFAULT_USER_ID));
  await tx.delete(authSessions).where(eq(authSessions.userId, DEFAULT_USER_ID));
});
await closeDb();
console.log("管理员密码已清除，请打开网页重新设置");
