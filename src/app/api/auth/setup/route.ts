import { accountInput, setupAdmin } from "@/features/auth/service";
import { assertLocalHost, publicApi } from "@/lib/api";
import { setSessionToken } from "@/lib/session-cookie";

export const POST = publicApi(accountInput, async ({ body, req }) => {
  // 管理员账号只能在这台电脑上设置，避免对外开放后被别人抢先
  assertLocalHost(req);
  await setSessionToken(await setupAdmin(body));
});
