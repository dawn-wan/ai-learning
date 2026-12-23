import { z } from "zod";
import { createExam } from "@/features/exams/paper";
import { api } from "@/lib/api";

export const POST = api(
  z.object({ blueprintId: z.uuid() }),
  ({ userId, body }) => createExam(userId, body.blueprintId),
  { model: true },
);
