import { goalLimitsInput, setUserGoalLimits } from "@/features/admin/service";
import { api } from "@/lib/api";

export const PUT = api<{ id: string }, typeof goalLimitsInput>(
  goalLimitsInput,
  ({ userId, params, body }) => setUserGoalLimits(userId, params.id, body),
  { admin: true },
);
