import { startPlacement } from "@/features/placement/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(
  null,
  ({ userId, params }) => startPlacement(userId, params.id),
  { model: true },
);
