import { cookies } from "next/headers";
import { basePath } from "./app-path";
import { appUrl } from "./env";

const NAME = "ai_learning_session";
const cookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: appUrl()?.protocol === "https:",
  path: basePath || "/",
});

export async function readSessionToken(): Promise<string | null> {
  return (await cookies()).get(NAME)?.value || null;
}

export async function setSessionToken(token: string) {
  (await cookies()).set(NAME, token, {
    ...cookieOptions(),
    // 真正的有效期由服务器上的会话决定，这里取浏览器允许的最长时间
    maxAge: 400 * 86_400,
  });
}

export async function clearSessionToken() {
  (await cookies()).set(NAME, "", { ...cookieOptions(), maxAge: 0 });
}
