import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db";
import { listUserStats } from "@/features/admin/service";
import { DEFAULT_USER_ID } from "@/db/default-user";
import { authSessions } from "@/db/schema";
import { hashPassword, verifyPassword } from "./password";
import {
  accountInput,
  changePassword,
  createUser,
  findSessionUser,
  login,
  logout,
  needsSetup,
  register,
  resetPassword,
  setRegistration,
  setupAdmin,
} from "./service";

const limits = (globalThis as { __rateLimit?: Map<string, unknown> }).__rateLimit!;
beforeEach(() => limits.clear());
afterAll(closeDb);

const password = "correct horse";

describe("账号", () => {
  it("密码加盐保存，改了参数的旧密码仍能验证", async () => {
    const [a, b] = await Promise.all([hashPassword("密码12345"), hashPassword("密码12345")]);
    expect(a).not.toBe(b);
    expect(a).not.toContain("密码");
    expect(await verifyPassword("密码12345", a)).toBe(true);
    expect(await verifyPassword("密码12346", a)).toBe(false);
    expect(await verifyPassword("x", "")).toBe(false);
  });

  it("用户名和密码的格式", () => {
    expect(accountInput.safeParse({ username: "小明_1", password: "12345678" }).success).toBe(true);
    for (const username of ["a", "a b", "<b>", "x".repeat(33)]) {
      expect(accountInput.safeParse({ username, password: "12345678" }).success).toBe(false);
    }
    expect(accountInput.safeParse({ username: "ab", password: "1234567" }).success).toBe(false);
  });

  it("第一次设置账号后，原有数据的用户成为管理员，不能再次设置", async () => {
    expect(await needsSetup()).toBe(true);
    // 没设置密码前不能登录
    await expect(login({ username: "我", password: "" })).rejects.toThrow("不对");
    const token = await setupAdmin({ username: "Admin", password });
    expect(await findSessionUser(token)).toEqual({
      id: DEFAULT_USER_ID,
      name: "Admin",
      role: "admin",
    });
    expect(await needsSetup()).toBe(false);
    await expect(setupAdmin({ username: "evil", password })).rejects.toThrow("已经设置过了");
  });

  it("登录不区分用户名大小写；密码错误和用户不存在的提示一样；退出后令牌失效", async () => {
    const token = await login({ username: "ADMIN", password });
    expect((await findSessionUser(token))?.id).toBe(DEFAULT_USER_ID);
    const wrong = await login({ username: "admin", password: "x" }).catch((e) => e.message);
    const missing = await login({ username: "nobody", password: "x" }).catch((e) => e.message);
    expect(wrong).toBe(missing);
    await logout(token);
    expect(await findSessionUser(token)).toBeNull();
    expect(await findSessionUser("乱写的")).toBeNull();
  });

  it("数据库里没有明文令牌；会话过期后失效", async () => {
    const token = await login({ username: "admin", password });
    const rows = await getDb().select().from(authSessions);
    expect(JSON.stringify(rows)).not.toContain(token);
    await getDb()
      .update(authSessions)
      .set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await findSessionUser(token)).toBeNull();
  });

  it("连续输错密码会被限制，不影响别的账号", async () => {
    for (let i = 0; i < 10; i++) {
      await expect(login({ username: "admin", password: "x" })).rejects.toThrow("不对");
    }
    await expect(login({ username: "Admin", password })).rejects.toThrow("操作太频繁");
    await expect(login({ username: "other", password })).rejects.toThrow("不对");
  });
});

describe("注册和管理", () => {
  it("默认不开放注册；只有管理员能开放；用户名不能重复", async () => {
    await expect(register({ username: "小红", password })).rejects.toThrow("没有开放注册");
    await setRegistration(DEFAULT_USER_ID, true);
    const token = await register({ username: "小红", password });
    const user = (await findSessionUser(token))!;
    expect(user.role).toBe("user");
    await expect(register({ username: "小红", password })).rejects.toThrow("已被使用");
    await expect(register({ username: "ADMIN", password })).rejects.toThrow("已被使用");
    await expect(setRegistration(user.id, false)).rejects.toThrow("只有管理员");
    await expect(listUserStats(user.id)).rejects.toThrow("只有管理员");
    await expect(createUser(user.id, { username: "x1", password })).rejects.toThrow("只有管理员");
    await expect(resetPassword(user.id, DEFAULT_USER_ID, password)).rejects.toThrow("只有管理员");
    const list = await listUserStats(DEFAULT_USER_ID);
    expect(JSON.stringify(list)).not.toContain("scrypt");
  });

  it("没有开放注册时，管理员也能添加用户", async () => {
    await setRegistration(DEFAULT_USER_ID, false);
    const { id } = await createUser(DEFAULT_USER_ID, { username: "小明", password });
    expect(await findSessionUser(await login({ username: "小明", password }))).toMatchObject({
      id,
      role: "user",
    });
    await expect(createUser(DEFAULT_USER_ID, { username: "小明", password })).rejects.toThrow(
      "已被使用",
    );
  });

  it("修改密码要验证当前密码，并让其他设备退出；管理员重设后全部退出", async () => {
    const here = await login({ username: "小红", password });
    const there = await login({ username: "小红", password });
    const { id } = (await findSessionUser(here))!;
    await expect(changePassword(id, here, { current: "x", next: "newpassword" })).rejects.toThrow(
      "当前密码不对",
    );
    await changePassword(id, here, { current: password, next: "newpassword" });
    expect(await findSessionUser(here)).not.toBeNull();
    expect(await findSessionUser(there)).toBeNull();
    await resetPassword(DEFAULT_USER_ID, id, "resetpassword");
    expect(await findSessionUser(here)).toBeNull();
    await login({ username: "小红", password: "resetpassword" });
  });
});
