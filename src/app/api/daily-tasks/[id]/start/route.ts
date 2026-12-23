import { startTask } from "@/features/plan/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(
  null,
  ({ userId, params }) => startTask(userId, params.id),
  { model: true },
);
