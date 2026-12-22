import { discardExam } from "@/features/exams/paper";
import { getExam } from "@/features/exams/service";
import { api } from "@/lib/api";

export const GET = api<{ id: string }>(null, ({ userId, params }) => getExam(userId, params.id));

export const DELETE = api<{ id: string }>(null, ({ userId, params }) =>
  discardExam(userId, params.id),
);
