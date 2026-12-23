import { logout } from "@/features/auth/service";
import { publicApi } from "@/lib/api";
import { clearSessionToken, readSessionToken } from "@/lib/session-cookie";

export const POST = publicApi(null, async () => {
  const token = await readSessionToken();
  if (token) await logout(token);
  await clearSessionToken();
});
