import { forceVoid } from "@/features/questions/reports";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(null, ({ userId, params }) => forceVoid(userId, params.id));
