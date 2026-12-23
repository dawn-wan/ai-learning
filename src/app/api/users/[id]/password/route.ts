import { resetInput, resetPassword } from "@/features/auth/service";
import { api } from "@/lib/api";

export const PUT = api<{ id: string }, typeof resetInput>(
  resetInput,
  ({ userId, params, body }) => resetPassword(userId, params.id, body.password),
  { admin: true },
);
