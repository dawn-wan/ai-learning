import { startExam } from "@/features/exams/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(null, ({ userId, params }) => startExam(userId, params.id));
