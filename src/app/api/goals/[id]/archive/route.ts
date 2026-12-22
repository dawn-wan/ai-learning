import { z } from "zod";
import { setGoalArchived } from "@/features/goals/service";
import { api } from "@/lib/api";

const schema = z.object({ archived: z.boolean() });

export const POST = api<{ id: string }, typeof schema>(schema, ({ userId, body, params }) =>
  setGoalArchived(userId, params.id, body.archived),
);
