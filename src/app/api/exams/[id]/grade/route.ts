import { requestGrade } from "@/features/exams/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(
  null,
  ({ userId, params }) => requestGrade(userId, params.id),
  { model: true },
);
