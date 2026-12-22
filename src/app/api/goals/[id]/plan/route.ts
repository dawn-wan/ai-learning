import { replan } from "@/features/plan/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(null, ({ userId, params }) => replan(userId, params.id));
