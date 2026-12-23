import { z } from "zod";
import { createBlueprint, requestBlueprint } from "@/features/exams/blueprints";
import { api } from "@/lib/api";

/** ai 为 true 时由模型起草，返回后台任务；否则直接建一份空白结构。 */
const schema = z.object({ goalId: z.uuid(), ai: z.boolean() });

export const POST = api(
  schema,
  ({ userId, body }) =>
    body.ai ? requestBlueprint(userId, body.goalId) : createBlueprint(userId, body.goalId),
  { model: true },
);
