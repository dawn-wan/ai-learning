import { startQuiz } from "@/features/practice/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(
  null,
  ({ userId, params }) => startQuiz(userId, params.id),
  { model: true },
);
