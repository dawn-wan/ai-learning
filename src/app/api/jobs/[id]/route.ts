import { getJob } from "@/features/jobs/service";
import { api } from "@/lib/api";

export const GET = api<{ id: string }>(null, ({ userId, params }) => getJob(userId, params.id));
