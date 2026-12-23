import { login, loginInput } from "@/features/auth/service";
import { publicApi } from "@/lib/api";
import { setSessionToken } from "@/lib/session-cookie";

export const POST = publicApi(loginInput, async ({ body }) => {
  await setSessionToken(await login(body));
});
