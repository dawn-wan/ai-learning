import { accountInput, createUser } from "@/features/auth/service";
import { api } from "@/lib/api";

export const POST = api(accountInput, ({ userId, body }) => createUser(userId, body), {
  admin: true,
});
