import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db";
import { DEFAULT_USER_ID } from "@/db/default-user";
import { authSessions, users } from "@/db/schema";
import { createProvider, updateProvider } from "@/features/llm-settings/service";
import { loadModels } from "@/llm/routing";
import { hashPassword, verifyPassword } from "./password";
import {
  accountInput,
  changePassword,
  findSessionUser,
  listUsers,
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
    await expect(listUsers(user.id)).rejects.toThrow("只有管理员");
    await expect(resetPassword(user.id, DEFAULT_USER_ID, password)).rejects.toThrow("只有管理员");
    const list = await listUsers(DEFAULT_USER_ID);
    expect(JSON.stringify(list)).not.toContain("scrypt");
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

describe("接口地址限制", () => {
  const input = (baseUrl: string) => ({
    name: "x",
    protocol: "openai" as const,
    baseUrl,
    enabled: true,
  });
  it("普通用户不能填本机和内网地址，发请求时也只允许公网；管理员可以用本机模型", async () => {
    const [user] = await getDb().select().from(users).where(eq(users.username, "小红"));
    for (const url of [
      "http://localhost:11434/v1",
      "http://127.0.0.1:5433",
      "http://192.168.1.1",
      "http://[::1]:80",
      "http://2130706433/",
    ]) {
      await expect(createProvider(user.id, input(url))).rejects.toThrow("只有管理员");
    }
    const { id } = await createProvider(user.id, input("https://api.example.com/v1"));
    await expect(updateProvider(user.id, id, input("http://10.0.0.1"))).rejects.toThrow(
      "只有管理员",
    );
    await createProvider(DEFAULT_USER_ID, input("http://localhost:11434/v1"));
    expect(await loadModels(user.id, [])).toEqual([]);
  });
});
