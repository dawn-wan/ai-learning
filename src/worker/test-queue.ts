import { runJob } from "./runner";
import { setQueue } from "./queue";

/** 测试用的内存队列：入队只记录，调用 drain 时按顺序执行。 */
export function createTestQueue() {
  const pending: string[] = [];
  setQueue({
    async send(_tx, jobId) {
      pending.push(jobId);
    },
  });
  return {
    pending,
    async drain() {
      while (pending.length) await runJob(pending.shift()!);
    },
  };
}
