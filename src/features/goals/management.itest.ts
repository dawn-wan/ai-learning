import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, expect, it } from "vitest";
import { closeDb, getDb } from "@/db";
import { goalOperationDays, users } from "@/db/schema";
import { setUserGoalLimits } from "@/features/admin/service";
import { enableDemo } from "@/features/llm-settings/service";
import { loadSyllabus } from "@/features/syllabus/service";
import { addDays, localDate } from "@/lib/time";
import { clearMocks, setMock } from "@/llm/adapters/mock";
import { createDemoGoal, demoSpec } from "@/test-goal";
import { createTestUser } from "@/test-utils";
import { setQueue } from "@/worker/queue";
import { createTestQueue } from "@/worker/test-queue";
import { getGoalQuota } from "./quota";
import { createGoal, deleteGoal, getGoal, listGoals, setGoalArchived } from "./service";
import { editGoal, previewGoal, reviseGoalOutline } from "./submit";

afterEach(() => {
  clearMocks();
  setQueue(undefined);
});
afterAll(closeDb);

async function demoUser() {
  const userId = await createTestUser();
  await enableDemo(userId);
  return userId;
}

it("只在确认最新版后入队，并按确认的模块生成知识点", async () => {
  const queue = createTestQueue();
  const userId = await demoUser();
  const { outline } = await previewGoal(userId, demoSpec, true);
  expect(outline).toBeDefined();
  const revised = await reviseGoalOutline(userId, {
    revision: outline!.revision,
    feedback: "多讲方程建模",
  });
  expect(revised.modules[0].description).toContain("多讲方程建模");
  await expect(createGoal(userId, randomUUID())).rejects.toMatchObject({
    code: "goal_outline_changed",
  });
  await expect(createGoal(userId, outline!.revision)).rejects.toMatchObject({
    code: "goal_outline_changed",
  });
  await expect(createGoal(await createTestUser(), revised.revision)).rejects.toMatchObject({
    code: "goal_outline_changed",
  });
  expect(await listGoals(userId)).toEqual([]);
  expect(queue.pending).toEqual([]);
  expect((await getGoalQuota(userId)).remaining).toBe(2);
  setMock("syllabus_modules", () => {
    throw new Error("已经确认的大纲不应再生成");
  });

  const [first, second] = await Promise.all([
    createGoal(userId, revised.revision),
    createGoal(userId, revised.revision),
  ]);
  expect(first).toEqual(second);
  expect(queue.pending).toEqual([first.jobId]);
  await queue.drain();
  const goal = await getGoal(userId, first.id);
  expect(goal.status).toBe("active");
  const syllabus = await loadSyllabus(goal.syllabusId);
  expect(syllabus.modules[0].description).toBe(revised.modules[0].description);
  expect(syllabus.points).toHaveLength(9);
  expect((await getGoalQuota(userId)).remaining).toBe(1);
});

it("入队失败后可以再次确认，失败的操作不扣额度", async () => {
  const userId = await demoUser();
  const { outline } = await previewGoal(userId, demoSpec, true);
  setQueue({
    async send() {
      throw new Error("队列暂不可用");
    },
  });
  await expect(createGoal(userId, outline!.revision)).rejects.toThrow("队列暂不可用");
  expect(await listGoals(userId)).toEqual([]);
  expect((await getGoalQuota(userId)).remaining).toBe(2);
  const queue = createTestQueue();
  const result = await createGoal(userId, outline!.revision);
  expect(queue.pending).toEqual([result.jobId]);
});

it("创建、编辑、归档和删除共用每日额度，并按用户本地日期刷新", async () => {
  const queue = createTestQueue();
  const userId = await demoUser();
  const { id } = await createDemoGoal(userId, demoSpec);
  await queue.drain();
  await setGoalArchived(userId, id, true);
  await expect(editGoal(userId, id, { ...demoSpec, dailyMinutes: 30 })).rejects.toMatchObject({
    code: "goal_daily_limit",
  });
  await expect(deleteGoal(userId, id)).rejects.toMatchObject({ code: "goal_daily_limit" });
  await expect(previewGoal(userId, demoSpec, true)).rejects.toMatchObject({
    code: "goal_daily_limit",
  });
  const [{ timezone }] = await getDb().select().from(users).where(eq(users.id, userId));
  await getDb()
    .update(goalOperationDays)
    .set({ day: addDays(localDate(timezone), -1) })
    .where(eq(goalOperationDays.userId, userId));
  expect((await getGoalQuota(userId)).remaining).toBe(2);
  const [left, right] = await Promise.allSettled([
    setGoalArchived(userId, id, false),
    editGoal(userId, id, { ...demoSpec, dailyMinutes: 30 }),
  ]);
  expect([left.status, right.status]).toEqual(["fulfilled", "fulfilled"]);
  await expect(deleteGoal(userId, id)).rejects.toMatchObject({ code: "goal_daily_limit" });

  await expect(
    setUserGoalLimits(await createTestUser("user"), userId, {
      maxGoals: 2,
      dailyGoalOperations: 4,
    }),
  ).rejects.toMatchObject({ code: "forbidden" });
  await setUserGoalLimits(userId, userId, { maxGoals: 2, dailyGoalOperations: 3 });
  const deletions = await Promise.allSettled([deleteGoal(userId, id), deleteGoal(userId, id)]);
  expect(deletions.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(await getGoalQuota(userId)).toMatchObject({ total: 0, remaining: 0 });
  await expect(previewGoal(userId, demoSpec, true)).rejects.toMatchObject({
    code: "goal_daily_limit",
  });
});

it("默认最多保留两个目标，归档仍占名额，管理员可调整", async () => {
  const queue = createTestQueue();
  const userId = await demoUser();
  const first = await createDemoGoal(userId, demoSpec);
  await createDemoGoal(userId, demoSpec);
  await queue.drain();
  expect(await getGoalQuota(userId)).toMatchObject({ maxGoals: 2, total: 2, remaining: 0 });
  await setUserGoalLimits(userId, userId, { maxGoals: 2, dailyGoalOperations: 6 });
  await setGoalArchived(userId, first.id, true);
  await expect(previewGoal(userId, demoSpec, true)).rejects.toMatchObject({
    code: "goal_count_limit",
  });
  await setUserGoalLimits(userId, userId, { maxGoals: 3, dailyGoalOperations: 6 });
  await createDemoGoal(userId, demoSpec);
  expect(await getGoalQuota(userId)).toMatchObject({ maxGoals: 3, total: 3, remaining: 2 });
});
