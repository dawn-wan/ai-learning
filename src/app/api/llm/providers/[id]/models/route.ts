import { addModel, listAvailableModels, modelInput } from "@/features/llm-settings/service";
import { api } from "@/lib/api";

type P = { id: string };

/** 向厂商查询可以添加的模型 */
export const GET = api<P>(null, ({ userId, params }) => listAvailableModels(userId, params.id), {
  model: true,
  admin: true,
});
export const POST = api<P, typeof modelInput>(
  modelInput,
  ({ userId, body, params }) => addModel(userId, params.id, body),
  { admin: true },
);
