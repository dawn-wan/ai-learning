import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db";
import { practiceSessions } from "@/db/schema";
import { startPractice } from "@/features/practice/service";
import { createTestGoal } from "@/test-goal";
import { createTestUser } from "@/test-utils";
import { createTestQueue } from "@/worker/test-queue";
import { loadPaper } from "./service";

const queue = createTestQueue();
let g: Awaited<ReturnType<typeof createTestGoal>>;
let id: string;
beforeAll(async () => {
  g = await createTestGoal(queue);
  ({ id } = await startPractice(g.userId, {
    goalId: g.goalId,
    kpIds: [g.points[0].id],
    count: 3,
    difficulty: 2,
    types: ["single"],
  }));
  await queue.drain();
});
afterAll(closeDb);

const update = (set: Partial<typeof practiceSessions.$inferInsert>) =>
  getDb().update(practiceSessions).set(set).where(eq(practiceSessions.id, id));

describe("导出试卷", () => {
  it("普通练习不能当试卷导出；交卷前不能导出；别人看不到", async () => {
    await expect(loadPaper(g.userId, id)).rejects.toThrow("不存在");
    const [{ items }] = await getDb()
      .select()
      .from(practiceSessions)
      .where(eq(practiceSessions.id, id));
    await update({
      mode: "exam",
      durationMin: 30,
      items: items.map((x, i) => ({ ...x, section: i < 2 ? "单选题" : "压轴题", score: 5 + i })),
    });
    await expect(loadPaper(g.userId, id)).rejects.toThrow("交卷后才能导出");
    await update({ status: "submitted" });
    await expect(loadPaper(await createTestUser(), id)).rejects.toThrow("不存在");
  });

  it("按部分分组，题号连续，分值用卷面分值", async () => {
    const paper = await loadPaper(g.userId, id);
    expect(paper).toMatchObject({ total: 18, durationMin: 30 });
    expect(
      paper.sections.map((s) => [s.name, s.questions.map((q) => [q.number, q.maxScore])]),
    ).toEqual([
      [
        "单选题",
        [
          [1, 5],
          [2, 6],
        ],
      ],
      ["压轴题", [[3, 7]]],
    ]);
  });
});
