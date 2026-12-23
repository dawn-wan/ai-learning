import { accountInput, register } from "@/features/auth/service";
import { publicApi } from "@/lib/api";
import { setSessionToken } from "@/lib/session-cookie";

export const POST = publicApi(accountInput, async ({ body }) => {
  await setSessionToken(await register(body));
});
