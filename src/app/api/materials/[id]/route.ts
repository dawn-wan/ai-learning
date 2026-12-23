import { removeMaterial } from "@/features/materials/service";
import { api } from "@/lib/api";

export const DELETE = api<{ id: string }>(null, ({ userId, params }) =>
  removeMaterial(userId, params.id),
);
