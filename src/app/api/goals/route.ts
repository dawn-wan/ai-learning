import { createGoal } from "@/features/goals/service";
import { confirmOutlineInput } from "@/features/goals/submit";
import { api } from "@/lib/api";

export const POST = api(confirmOutlineInput, ({ userId, body }) =>
  createGoal(userId, body.revision),
);
