import { retryMaterial } from "@/features/materials/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(
  null,
  ({ userId, params }) => retryMaterial(userId, params.id),
  { model: true },
);
