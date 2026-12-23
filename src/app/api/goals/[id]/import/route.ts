import { z } from "zod";
import { getGoal, syllabusJobKey } from "@/features/goals/service";
import { enqueueJob } from "@/features/jobs/service";
import { api } from "@/lib/api";

const schema = z.object({
  text: z.string().trim().min(20, "大纲内容太短").max(200_000, "大纲超过 20 万字，请分次导入"),
});

export const POST = api<{ id: string }, typeof schema>(
  schema,
  async ({ userId, body, params }) => {
    const goal = await getGoal(userId, params.id);
    const job = await enqueueJob(
      userId,
      "syllabus_import",
      { goalId: goal.id, text: body.text },
      syllabusJobKey(goal.id),
    );
    return { jobId: job.id };
  },
  { model: true },
);
