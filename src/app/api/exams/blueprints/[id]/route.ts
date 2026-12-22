import { blueprintInput, deleteBlueprint, updateBlueprint } from "@/features/exams/blueprints";
import { api } from "@/lib/api";

export const PUT = api<{ id: string }, typeof blueprintInput>(
  blueprintInput,
  ({ userId, params, body }) => updateBlueprint(userId, params.id, body),
);

export const DELETE = api<{ id: string }>(null, ({ userId, params }) =>
  deleteBlueprint(userId, params.id),
);
