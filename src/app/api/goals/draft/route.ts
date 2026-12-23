import { draftGoal, finalizeInput } from "@/features/goals/service";
import { api } from "@/lib/api";

export const POST = api(finalizeInput, ({ userId, body }) => draftGoal(userId, body), {
  model: true,
});
