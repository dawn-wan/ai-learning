import { deleteModel, modelInput, updateModel } from "@/features/llm-settings/service";
import { api } from "@/lib/api";

type P = { id: string };

export const PUT = api<P, typeof modelInput>(
  modelInput,
  ({ userId, body, params }) => updateModel(userId, params.id, body),
  { admin: true },
);
export const DELETE = api<P>(null, ({ userId, params }) => deleteModel(userId, params.id), {
  admin: true,
});
