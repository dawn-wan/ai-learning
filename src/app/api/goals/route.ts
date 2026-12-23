import { createGoal } from "@/features/goals/service";
import { goalSpecSchema } from "@/features/goals/spec";
import { api } from "@/lib/api";

export const POST = api(goalSpecSchema, ({ userId, body }) => createGoal(userId, body), {
  model: true,
});
