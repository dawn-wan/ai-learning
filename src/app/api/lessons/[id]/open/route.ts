import { openLesson } from "@/features/lessons/service";
import { prefetchQuiz } from "@/features/practice/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(
  null,
  async ({ userId, params }) => {
    const { jobId, prefetch } = await openLesson(userId, params.id);
    if (prefetch) await prefetchQuiz(userId, params.id);
    return { jobId };
  },
  { model: true },
);
