import { z } from "zod";
import { submitGoal } from "@/features/goals/submit";
import { goalSpecSchema } from "@/features/goals/spec";
import { api } from "@/lib/api";

/** accept：看过「时间不够」的提醒，仍然要创建 */
const input = z.object({ spec: goalSpecSchema, accept: z.boolean() });

export const POST = api(input, ({ userId, body }) => submitGoal(userId, body.spec, body.accept), {
  model: true,
});
