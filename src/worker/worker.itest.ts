import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, getPool } from "@/db";
import { enqueueJob, findActiveJob, getJob, retryJob } from "@/features/jobs/service";
import { createTestUser } from "@/test-utils";
import { setQueue, stopBoss } from "./queue";
import { createTestQueue } from "./test-queue";

let child: ChildProcess | undefined;

afterAll(async () => {
  child?.kill("SIGKILL");
  await stopBoss();
  await closeDb();
});

describe("任务状态", () => {
  it("记录进度和结果；完成后再次执行没有效果", async () => {
    const q = createTestQueue();
    const userId = await createTestUser();
    const { id } = await enqueueJob(userId, "demo", { steps: 2, delayMs: 0 });
    await q.drain();
    const done = await getJob(userId, id);
    expect(done).toMatchObject({ status: "succeeded", progress: 1, stage: "第 2 / 2 步" });
    q.pending.push(id);
    await q.drain();
    expect(await getJob(userId, id)).toEqual(done);
  });

  it("同一件事不会重复创建，做完后可以再次创建", async () => {
    const q = createTestQueue();
    const userId = await createTestUser();
    const input = { steps: 1, delayMs: 0 };
    const a = await enqueueJob(userId, "demo", input, "k");
    const b = await enqueueJob(userId, "demo", input, "k");
    expect(b).toEqual({ id: a.id, created: false });
    expect(await findActiveJob(userId, "k")).toBe(a.id);
    await q.drain();
    expect((await enqueueJob(userId, "demo", input, "k")).created).toBe(true);
  });

  it("失败后显示原因并可以重试；别人看不到我的任务", async () => {
    const q = createTestQueue();
    const userId = await createTestUser();
    const { id } = await enqueueJob(userId, "demo", { steps: 2, delayMs: 0, failAt: 2 });
    await q.drain();
    expect(await getJob(userId, id)).toMatchObject({
      status: "failed",
      error: "第 2 步按要求失败",
    });
    await retryJob(userId, id);
    expect(q.pending).toEqual([id]);
    await expect(retryJob(userId, id)).rejects.toThrow();
    await expect(getJob(await createTestUser(), id)).rejects.toThrow("不存在");
  });
});

describe("真实队列", () => {
  const startWorker = () => {
    child = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "src/worker/main.ts"], {
      stdio: "ignore",
      env: process.env,
    });
  };
  const waitFor = async (check: () => Promise<boolean>, ms: number) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("等待超时");
  };

  it("worker 中途被强行结束，重启后任务会继续完成", { timeout: 50_000 }, async () => {
    setQueue(undefined);
    const userId = await createTestUser();
    const { id } = await enqueueJob(userId, "demo", { steps: 10, delayMs: 300 });
    startWorker();
    await waitFor(async () => (await getJob(userId, id)).progress >= 0.2, 20_000);
    // 整个进程树一起结束，模拟断电
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(child!.pid), "/t", "/f"], { stdio: "ignore" });
    } else child!.kill("SIGKILL");
    await new Promise((r) => child!.once("exit", r));
    const { status } = await getJob(userId, id);
    expect(status).toBe("running");
    // 不等 30 秒心跳超时，直接把心跳改旧
    await getPool().query(
      "update pgboss.job set heartbeat_on = now() - interval '5 minutes' where data->>'jobId' = $1",
      [id],
    );
    startWorker();
    await waitFor(async () => (await getJob(userId, id)).status === "succeeded", 40_000);
  });
});
