import { retryJob } from "@/features/jobs/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(null, ({ userId, params }) => retryJob(userId, params.id), {
  model: true,
});
