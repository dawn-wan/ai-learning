import { sql } from "drizzle-orm";
import { fromDrizzle, PgBoss } from "pg-boss";
import type { Tx } from "@/db";
import { env } from "@/lib/env";

export const QUEUE = "generation";

/**
 * 心跳 30 秒：worker 被强行结束后，约 30～60 秒内任务会被重新领取。
 * 业务失败由 runner 自己记录，不靠这里重试；这里的重试只针对进程崩溃。
 */
const QUEUE_OPTIONS = {
  heartbeatSeconds: 30,
  expireInSeconds: 3600,
  retryLimit: 5,
  retryDelay: 1,
};

export interface QueueDriver {
  send(tx: Tx, jobId: string): Promise<void>;
}

const store = globalThis as unknown as { __boss?: Promise<PgBoss>; __queue?: QueueDriver };

/** 建立 pg-boss 连接。只有 worker 进程需要 supervise（处理心跳超时）。 */
export async function startBoss(supervise: boolean): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString: env().DATABASE_URL,
    max: supervise ? 5 : 2,
    supervise,
    schedule: false,
    superviseIntervalSeconds: 15,
    monitorIntervalSeconds: 15,
  });
  boss.on("error", (e) => console.error("[任务队列]", e.message));
  await boss.start();
  await boss.createQueue(QUEUE, QUEUE_OPTIONS);
  return boss;
}

const pgBossDriver: QueueDriver = {
  async send(tx, jobId) {
    store.__boss ??= startBoss(false).catch((e) => {
      store.__boss = undefined;
      throw e;
    });
    const boss = await store.__boss;
    // 和 generation_jobs 的写入在同一个事务里，不会出现「有记录但没入队」
    await boss.send(QUEUE, { jobId }, { db: fromDrizzle(tx, sql) });
  },
};

export const getQueue = (): QueueDriver => store.__queue ?? pgBossDriver;

/** 测试用：替换队列实现。 */
export function setQueue(driver: QueueDriver | undefined) {
  store.__queue = driver;
}

export async function stopBoss() {
  if (store.__boss) await (await store.__boss).stop({ graceful: false });
  store.__boss = undefined;
}
