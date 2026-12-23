import { testModel } from "@/features/llm-settings/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(
  null,
  ({ userId, params }) => testModel(userId, params.id),
  { model: true, admin: true },
);
