import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, lt, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { DEFAULT_USER_ID } from "@/db/default-user";
import { authSessions, users } from "@/db/schema";
import { AppError, notFound } from "@/lib/errors";
import { clearRateLimit, rateLimit } from "@/lib/rate-limit";
import { hashPassword, verifyPassword } from "./password";

const DAY = 86_400_000;
const SESSION_DAYS = 30;
const MINUTE = 60_000;

export type CurrentUser = { id: string; name: string; role: "admin" | "user" };

const password = z.string().min(8, "密码至少 8 位").max(200, "密码太长");
export const accountInput = z.object({
  username: z
    .string()
    .trim()
    .regex(/^[\p{L}\p{N}_.-]{2,32}$/u, "用户名为 2～32 位的文字、数字或 _ . -"),
  password,
});
export const loginInput = z.object({
  username: z.string().trim().min(1, "请填写用户名").max(100),
  password: z.string().min(1, "请填写密码").max(200),
});
export const passwordInput = z.object({ current: z.string().max(200), next: password });
export const resetInput = z.object({ password });

/** 用户名不区分大小写 */
const normalize = (username: string) => username.normalize("NFKC").toLowerCase();
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

async function createSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  await getDb()
    .delete(authSessions)
    .where(lt(authSessions.expiresAt, new Date(now)));
  await getDb()
    .insert(authSessions)
    .values({
      tokenHash: hashToken(token),
      userId,
      expiresAt: new Date(now + SESSION_DAYS * DAY),
    });
  return token;
}

/** 按令牌找登录的用户。经常使用时自动延长有效期。 */
export async function findSessionUser(token: string): Promise<CurrentUser | null> {
  const tokenHash = hashToken(token);
  const [row] = await getDb()
    .select({
      id: users.id,
      name: users.name,
      role: users.role,
      expiresAt: authSessions.expiresAt,
    })
    .from(authSessions)
    .innerJoin(users, eq(authSessions.userId, users.id))
    .where(eq(authSessions.tokenHash, tokenHash));
  const left = row ? row.expiresAt.getTime() - Date.now() : 0;
  if (left <= 0) return null;
  if (left < (SESSION_DAYS - 1) * DAY) {
    await getDb()
      .update(authSessions)
      .set({ expiresAt: new Date(Date.now() + SESSION_DAYS * DAY) })
      .where(eq(authSessions.tokenHash, tokenHash));
  }
  return { id: row.id, name: row.name, role: row.role };
}

export async function logout(token: string) {
  await getDb()
    .delete(authSessions)
    .where(eq(authSessions.tokenHash, hashToken(token)));
}

/** 第一次使用：加登录之前的数据都在默认用户名下，给它设好账号后才能登录。 */
export async function needsSetup(): Promise<boolean> {
  const [row] = await getDb()
    .select({ hash: users.passwordHash })
    .from(users)
    .where(eq(users.id, DEFAULT_USER_ID));
  return !!row && row.hash === null;
}

export async function setupAdmin(input: z.infer<typeof accountInput>): Promise<string> {
  rateLimit("setup", 10, 15 * MINUTE);
  const [row] = await getDb()
    .update(users)
    .set({
      name: input.username,
      username: normalize(input.username),
      passwordHash: await hashPassword(input.password),
      role: "admin",
    })
    .where(and(eq(users.id, DEFAULT_USER_ID), isNull(users.passwordHash)))
    .returning({ id: users.id });
  if (!row) throw new AppError("已经设置过了，请直接登录", 409);
  return createSession(row.id);
}

/** 用户不存在时也做一次同样耗时的计算，不能从响应时间看出用户名是否存在 */
let dummy: Promise<string> | undefined;

export async function login(input: z.infer<typeof loginInput>): Promise<string> {
  const username = normalize(input.username);
  rateLimit("login", 60, MINUTE);
  rateLimit(`login:${username}`, 10, 15 * MINUTE);
  const [user] = await getDb()
    .select({ id: users.id, hash: users.passwordHash })
    .from(users)
    .where(eq(users.username, username));
  const ok = await verifyPassword(
    input.password,
    user?.hash ?? (await (dummy ??= hashPassword(randomBytes(16).toString("hex")))),
  );
  if (!user?.hash || !ok) throw new AppError("用户名或密码不对", 401, "bad_credentials");
  clearRateLimit(`login:${username}`);
  return createSession(user.id);
}

/** 是否开放注册，由管理员决定，默认关闭。 */
export async function registrationOpen(): Promise<boolean> {
  const [row] = await getDb()
    .select({ settings: users.settings })
    .from(users)
    .where(eq(users.id, DEFAULT_USER_ID));
  return !!row?.settings.allowRegister;
}

export async function register(input: z.infer<typeof accountInput>): Promise<string> {
  rateLimit("register", 20, 60 * MINUTE);
  if (!(await registrationOpen())) throw new AppError("没有开放注册，请联系管理员", 403);
  return createSession((await insertUser(input)).id);
}

async function insertUser(input: z.infer<typeof accountInput>) {
  const [row] = await getDb()
    .insert(users)
    .values({
      name: input.username,
      username: normalize(input.username),
      passwordHash: await hashPassword(input.password),
    })
    .onConflictDoNothing()
    .returning({ id: users.id });
  if (!row) throw new AppError("用户名已被使用", 409);
  return row;
}

/** 管理员直接添加普通用户，不受是否开放注册影响。 */
export async function createUser(adminId: string, input: z.infer<typeof accountInput>) {
  await assertAdmin(adminId);
  return insertUser(input);
}

/** 修改密码后，其他设备需要重新登录。 */
export async function changePassword(
  userId: string,
  token: string,
  input: z.infer<typeof passwordInput>,
) {
  rateLimit(`password:${userId}`, 10, 15 * MINUTE);
  const [user] = await getDb()
    .select({ hash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId));
  if (!user?.hash || !(await verifyPassword(input.current, user.hash))) {
    throw new AppError("当前密码不对");
  }
  const passwordHash = await hashPassword(input.next);
  await getDb().transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
    await tx
      .delete(authSessions)
      .where(and(eq(authSessions.userId, userId), ne(authSessions.tokenHash, hashToken(token))));
  });
}

export async function assertAdmin(userId: string) {
  const [user] = await getDb().select({ role: users.role }).from(users).where(eq(users.id, userId));
  if (user?.role !== "admin") throw new AppError("只有管理员可以操作", 403, "forbidden");
}

export async function setRegistration(userId: string, allowRegister: boolean) {
  await assertAdmin(userId);
  await getDb().transaction(async (tx) => {
    const [row] = await tx
      .select({ settings: users.settings })
      .from(users)
      .where(eq(users.id, DEFAULT_USER_ID))
      .for("update");
    await tx
      .update(users)
      .set({ settings: { ...row.settings, allowRegister } })
      .where(eq(users.id, DEFAULT_USER_ID));
  });
}

/** 别人忘记密码时由管理员重设，之后对方需要重新登录。 */
export async function resetPassword(adminId: string, id: string, next: string) {
  await assertAdmin(adminId);
  if (id === adminId) throw new AppError("请用「修改密码」改自己的密码");
  const passwordHash = await hashPassword(next);
  await getDb().transaction(async (tx) => {
    const rows = await tx
      .update(users)
      .set({ passwordHash })
      .where(eq(users.id, id))
      .returning({ id: users.id });
    if (!rows.length) throw notFound("用户");
    await tx.delete(authSessions).where(eq(authSessions.userId, id));
  });
}
