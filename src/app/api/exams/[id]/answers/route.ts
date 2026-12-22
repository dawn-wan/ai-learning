import { draftInput, saveDrafts } from "@/features/exams/service";
import { api } from "@/lib/api";

export const PUT = api<{ id: string }, typeof draftInput>(draftInput, ({ userId, params, body }) =>
  saveDrafts(userId, params.id, body),
);
