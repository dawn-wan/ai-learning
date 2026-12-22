import { getSession } from "@/features/practice/service";
import { api } from "@/lib/api";

export const GET = api<{ id: string }>(null, ({ userId, params }) => getSession(userId, params.id));
