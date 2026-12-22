import { closeDb } from "@/db";
import { submitOverdue } from "@/features/exams/service";
import { QUEUE, startBoss } from "./queue";
import { runJob } from "./runner";

const boss = await startBoss(true);
await boss.work<{ jobId: string }>(
  QUEUE,
  { localConcurrency: 3, pollingIntervalSeconds: 1 },
  async ([job]) => runJob(job.data.jobId),
);
console.log("[后台任务] 已启动，等待任务");

/** 浏览器关着时，到点的考试由这里自动交卷。 */
const SWEEP_MS = 15_000;
const sweep = () => submitOverdue().catch((e) => console.error("[自动交卷]", e));
void sweep();
const sweeper = setInterval(sweep, SWEEP_MS);

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(sweeper);
  // 等正在执行的任务最多 5 秒；没做完的会在下次启动后重新执行
  await boss.stop({ graceful: true, timeout: 5000 });
  await closeDb();
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
