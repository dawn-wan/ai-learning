import { askQuestionInput, createAsk } from "@/features/asks/service";
import { api } from "@/lib/api";

export const POST = api(askQuestionInput, ({ userId, body }) => createAsk(userId, body), {
  model: true,
});
