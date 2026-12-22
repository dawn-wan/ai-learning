import { answerInput, getSession, submitAnswer } from "@/features/practice/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }, typeof answerInput>(
  answerInput,
  async ({ userId, body, params }) => {
    await submitAnswer(userId, params.id, body);
    return getSession(userId, params.id);
  },
);
