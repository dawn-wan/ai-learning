import { submitExam } from "@/features/exams/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(
  null,
  ({ userId, params }) => submitExam(userId, params.id),
  { model: true },
);
