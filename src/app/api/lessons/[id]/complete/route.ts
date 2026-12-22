import { z } from "zod";
import { setLessonCompleted } from "@/features/lessons/service";
import { api } from "@/lib/api";

const schema = z.object({ completed: z.boolean() });

export const POST = api<{ id: string }, typeof schema>(schema, ({ userId, body, params }) =>
  setLessonCompleted(userId, params.id, body.completed),
);
