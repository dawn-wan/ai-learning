import { reportInput, reportQuestion } from "@/features/questions/reports";
import { api } from "@/lib/api";

export const POST = api<{ id: string }, typeof reportInput>(
  reportInput,
  ({ userId, body, params }) => reportQuestion(userId, params.id, body.reason),
  { model: true },
);
