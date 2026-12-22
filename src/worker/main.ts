import { closeDb } from "@/db";
import { QUEUE, startBoss } from "./queue";
import { runJob } from "./runner";

const boss = await startBoss(true);
await boss.work<{ jobId: string }>(
  QUEUE,
  { localConcurrency: 3, pollingIntervalSeconds: 1 },
  async ([job]) => runJob(job.data.jobId),
);
console.log("[后台任务] 已启动，等待任务");

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  // 等正在执行的任务最多 5 秒；没做完的会在下次启动后重新执行
  await boss.stop({ graceful: true, timeout: 5000 });
  await closeDb();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
