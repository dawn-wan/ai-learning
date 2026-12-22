import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { generationJobs } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { handlers } from "./handlers";
import type { JobContext, JobType } from "./types";

/** 执行一个任务并记录状态。已经完成或失败的任务不会再执行。 */
export async function runJob(jobId: string): Promise<void> {
  const db = getDb();
  const [job] = await db
    .update(generationJobs)
    .set({ status: "running", error: null })
    .where(and(eq(generationJobs.id, jobId), inArray(generationJobs.status, ["queued", "running"])))
    .returning();
  if (!job) return;
  const set = (v: Partial<typeof generationJobs.$inferInsert>) =>
    db.update(generationJobs).set(v).where(eq(generationJobs.id, jobId));
  try {
    const handler = handlers[job.type as JobType] as (
      ctx: JobContext<JobType>,
    ) => Promise<Record<string, unknown> | void>;
    if (!handler) throw new AppError(`未知的任务类型：${job.type}`);
    const output = await handler({
      jobId,
      userId: job.userId,
      input: job.input as never,
      report: async (progress, stage) => {
        await set({ progress, stage });
      },
    });
    await set({ status: "succeeded", progress: 1, output: output ?? {} });
  } catch (e) {
    // 模型调用在网关里已经重试过，这里直接标为失败，由用户决定是否重试
    if (!(e instanceof AppError)) console.error(`[任务 ${job.type}]`, e);
    await set({
      status: "failed",
      error: e instanceof AppError ? e.message : "内部错误，详情见终端日志",
    });
  }
}
