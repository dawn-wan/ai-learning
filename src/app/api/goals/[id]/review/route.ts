import { startReview } from "@/features/review/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(
  null,
  ({ userId, params }) => startReview(userId, params.id),
  { model: true },
);
