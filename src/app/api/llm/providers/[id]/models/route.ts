import { addModel, modelInput } from "@/features/llm-settings/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }, typeof modelInput>(modelInput, ({ userId, body, params }) =>
  addModel(userId, params.id, body),
);
