import { mistakeUpdate, updateMistake } from "@/features/mistakes/service";
import { api } from "@/lib/api";

export const PATCH = api<{ id: string }, typeof mistakeUpdate>(
  mistakeUpdate,
  ({ userId, body, params }) => updateMistake(userId, params.id, body),
);
