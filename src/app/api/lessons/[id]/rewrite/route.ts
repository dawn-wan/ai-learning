import { requestRewrite, rewriteInput } from "@/features/lessons/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }, typeof rewriteInput>(
  rewriteInput,
  ({ userId, body, params }) => requestRewrite(userId, params.id, body),
  { model: true },
);
