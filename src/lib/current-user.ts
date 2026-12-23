import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { findSessionUser, needsSetup, type CurrentUser } from "@/features/auth/service";
import { readSessionToken } from "./session-cookie";

/** 当前登录的用户，没有登录时为空。同一次请求里只查一次数据库。 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = await readSessionToken();
  return token ? findSessionUser(token) : null;
});

/** 页面用：没有登录就转到登录页。接口的登录检查在 api() 里。 */
export async function requireUser(): Promise<CurrentUser> {
  return (await getCurrentUser()) ?? redirect((await needsSetup()) ? "/setup" : "/login");
}

/** 只给管理员看的页面。其他人当作不存在。 */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  return user.role === "admin" ? user : notFound();
}

export const getCurrentUserId = async () => (await requireUser()).id;
