import { createPoint, kpCreateInput } from "@/features/syllabus/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }, typeof kpCreateInput>(
  kpCreateInput,
  ({ userId, body, params }) => createPoint(userId, params.id, body),
);
