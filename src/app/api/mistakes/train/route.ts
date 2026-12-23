import { z } from "zod";
import { startTraining } from "@/features/mistakes/service";
import { api } from "@/lib/api";

const schema = z.object({
  ids: z.array(z.uuid()).min(1, "请选择错题").max(10, "一次最多强化 10 道错题"),
});

export const POST = api(schema, ({ userId, body }) => startTraining(userId, body.ids), {
  model: true,
});
