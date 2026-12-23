import { generateInput, requestQuestions } from "@/features/questions/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }, typeof generateInput>(
  generateInput,
  ({ userId, body, params }) => requestQuestions(userId, params.id, body),
  { model: true },
);
