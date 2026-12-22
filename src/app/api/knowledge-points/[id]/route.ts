import { deleteImpact, deletePoint, kpInput, updatePoint } from "@/features/syllabus/service";
import { api } from "@/lib/api";

type P = { id: string };

/** 删除前的影响说明 */
export const GET = api<P>(null, ({ userId, params }) => deleteImpact(userId, params.id));
export const PATCH = api<P, typeof kpInput>(kpInput, ({ userId, body, params }) =>
  updatePoint(userId, params.id, body),
);
export const DELETE = api<P>(null, ({ userId, params }) => deletePoint(userId, params.id));
