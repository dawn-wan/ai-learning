import { clarifyGoal, clarifyInput } from "@/features/goals/service";
import { api } from "@/lib/api";

export const POST = api(clarifyInput, ({ userId, body }) => clarifyGoal(userId, body.text), {
  model: true,
});
