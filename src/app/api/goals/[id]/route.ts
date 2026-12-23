import { editGoal } from "@/features/goals/submit";
import { deleteGoal } from "@/features/goals/service";
import { goalSpecSchema } from "@/features/goals/spec";
import { api } from "@/lib/api";

type P = { id: string };

export const PUT = api<P, typeof goalSpecSchema>(
  goalSpecSchema,
  ({ userId, body, params }) => editGoal(userId, params.id, body),
  { model: true },
);
export const DELETE = api<P>(null, ({ userId, params }) => deleteGoal(userId, params.id));
