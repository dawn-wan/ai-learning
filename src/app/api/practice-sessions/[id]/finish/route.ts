import { finishSession } from "@/features/practice/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(null, ({ userId, params }) =>
  finishSession(userId, params.id),
);
