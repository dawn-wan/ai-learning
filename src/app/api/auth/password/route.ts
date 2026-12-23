import { changePassword, passwordInput } from "@/features/auth/service";
import { api } from "@/lib/api";
import { readSessionToken } from "@/lib/session-cookie";

export const PUT = api(passwordInput, async ({ userId, body }) =>
  changePassword(userId, (await readSessionToken()) ?? "", body),
);
