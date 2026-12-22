import { z } from "zod";
import { getSession, nextHint } from "@/features/practice/service";
import { api } from "@/lib/api";

const schema = z.object({ questionId: z.uuid() });

export const POST = api<{ id: string }, typeof schema>(schema, async ({ userId, body, params }) => {
  await nextHint(userId, params.id, body.questionId);
  return getSession(userId, params.id);
});
