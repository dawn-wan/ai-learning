import { openLesson } from "@/features/lessons/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(null, ({ userId, params }) =>
  openLesson(userId, params.id),
);
