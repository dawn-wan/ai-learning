import { and, eq, inArray } from "drizzle-orm";
import { getDb, type Tx } from "@/db";
import { generationJobs } from "@/db/schema";
import { AppError, notFound } from "@/lib/errors";
import type { JobInputs, JobType } from "@/worker/types";
import { getQueue } from "@/worker/queue";

/**
 * 创建后台任务。传 dedupeKey 时，如果同一件事已有未完成的任务，直接返回那一个。
 */
export async function enqueueJob<T extends JobType>(
  userId: string,
  type: T,
  input: JobInputs[T],
  dedupeKey?: string,
  db: Tx = getDb(),
): Promise<{ id: string; created: boolean }> {
  const queue = getQueue();
  for (let i = 0; i < 3; i++) {
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(generationJobs)
        .values({ userId, type, input, dedupeKey })
        .onConflictDoNothing()
        .returning({ id: generationJobs.id });
      if (row) await queue.send(tx, row.id);
      return row;
    });
    if (created) return { id: created.id, created: true };
    const [existing] = await db
      .select({ id: generationJobs.id })
      .from(generationJobs)
      .where(
        and(
          eq(generationJobs.userId, userId),
          eq(generationJobs.dedupeKey, dedupeKey!),
          inArray(generationJobs.status, ["queued", "running"]),
        ),
      );
    if (existing) return { id: existing.id, created: false };
    // 两步之间刚好完成了，重新创建
  }
  throw new AppError("任务创建失败，请重试", 409);
}

export async function getJob(userId: string, id: string) {
  const [job] = await getDb()
    .select()
    .from(generationJobs)
    .where(and(eq(generationJobs.id, id), eq(generationJobs.userId, userId)));
  if (!job) throw notFound("任务");
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    progress: job.progress,
    stage: job.stage,
    error: job.error,
    output: job.output,
    /** 排队超过 15 秒，多半是 worker 没有启动 */
    stalled: job.status === "queued" && Date.now() - job.updatedAt.getTime() > 15_000,
  };
}

/** 未完成的任务，用于页面刷新后恢复进度显示。 */
export async function findActiveJob(userId: string, dedupeKey: string): Promise<string | null> {
  const [job] = await getDb()
    .select({ id: generationJobs.id })
    .from(generationJobs)
    .where(
      and(
        eq(generationJobs.userId, userId),
        eq(generationJobs.dedupeKey, dedupeKey),
        inArray(generationJobs.status, ["queued", "running"]),
      ),
    );
  return job?.id ?? null;
}

export async function retryJob(userId: string, id: string) {
  await getJob(userId, id);
  const queue = getQueue();
  await getDb().transaction(async (tx) => {
    const rows = await tx
      .update(generationJobs)
      .set({ status: "queued", error: null, stage: "", progress: 0 })
      .where(
        and(
          eq(generationJobs.id, id),
          eq(generationJobs.userId, userId),
          eq(generationJobs.status, "failed"),
        ),
      )
      .returning({ id: generationJobs.id });
    if (!rows.length) throw new AppError("只有失败的任务可以重试");
    await queue.send(tx, id);
  });
}
