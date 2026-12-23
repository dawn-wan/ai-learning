import { deleteAsk } from "@/features/asks/service";
import { api } from "@/lib/api";

export const DELETE = api<{ id: string }>(null, ({ userId, params }) =>
  deleteAsk(userId, params.id),
);
