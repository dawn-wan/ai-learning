import { markRelearned } from "@/features/mistakes/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(null, ({ userId, params }) =>
  markRelearned(userId, params.id),
);
