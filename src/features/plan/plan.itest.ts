import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db";
import {
  attempts,
  dailyTasks,
  goals,
  kpEdges,
  lessonKps,
  lessons,
  mistakes,
  practiceSessions,
  reviewCards,
} from "@/db/schema";
import { listLessons, openLesson, setLessonCompleted } from "@/features/lessons/service";
import { listMistakes, startTraining } from "@/features/mistakes/service";
import { placementSummary, startPlacement } from "@/features/placement/service";
import { overrideScore } from "@/features/practice/grading";
import {
  finishSession,
  getSession,
  nextHint,
  startPractice,
  submitAnswer,
} from "@/features/practice/service";
import { loadMastery } from "@/features/progress/queries";
import type { QuestionType } from "@/features/questions/types";
import { dueCards, startReview } from "@/features/review/service";
import { clearMocks } from "@/llm/adapters/mock";
import { gatewayConfig } from "@/llm/gateway";
import { createTestGoal } from "@/test-goal";
import { answerAll, answerFor, loadQuestions } from "@/test-practice";
import { createTestQueue } from "@/worker/test-queue";
import { getTodayPlan, replan, startTask, studyStreak } from "./service";

const queue = createTestQueue();
beforeAll(() => void (gatewayConfig.backoffMs = 0));
afterEach(clearMocks);
afterAll(closeDb);

const later = (days: number) => new Date(Date.now() + days * 86_400_000);

async function practise(
  ctx: { userId: string; goalId: string },
  kpId: string,
  outcomes: boolean[],
  types: QuestionType[] = ["single", "judge", "fill", "single"],
) {
  const { id } = await startPractice(ctx.userId, {
    ...{ goalId: ctx.goalId, kpIds: [kpId], count: outcomes.length, difficulty: 3 },
    types,
  });
  await queue.drain();
  const list = await answerAll(ctx.userId, id, outcomes);
  await queue.drain();
  await finishSession(ctx.userId, id);
  return list;
}

describe("间隔复习", () => {
  it("掌握后建卡；到期前是已掌握，到期后需复习；做对后间隔变长", async () => {
    const ctx = await createTestGoal(queue);
    const kp = ctx.points[0];
    const first = await practise(ctx, kp.id, [true, true, true, true]);
    const card = async () => {
      const [c] = await getDb()
        .select()
        .from(reviewCards)
        .where(eq(reviewCards.goalId, ctx.goalId));
      return c;
    };
    const days = (c: Awaited<ReturnType<typeof card>>) =>
      Math.round((c.dueAt.getTime() - c.lastReviewAt.getTime()) / 86_400_000);
    const created = await card();
    expect(created).toMatchObject({ targetType: "kp", targetId: kp.id });
    expect(created.log).toHaveLength(1);
    expect(days(created)).toBe(3);
    expect((await loadMastery(ctx.goalId)).get(kp.id)!.status).toBe("mastered");
    expect(await dueCards(ctx.userId, ctx.goalId)).toHaveLength(0);
    const m = (await loadMastery(ctx.goalId, later(4))).get(kp.id)!;
    expect(m.status).toBe("due");
    expect(m.retrievability).toBeLessThan(0.95);
    await expect(startReview(ctx.userId, ctx.goalId)).rejects.toThrow("没有到期");

    // 把卡改成 4 天前学的
    const at = later(-4);
    await getDb()
      .update(reviewCards)
      .set({
        log: [{ ...created.log[0], at: at.toISOString() }],
        lastReviewAt: at,
        dueAt: later(-1),
      })
      .where(eq(reviewCards.id, created.id));
    const review = await startReview(ctx.userId, ctx.goalId);
    await queue.drain();
    const [q] = await loadQuestions(review.id, ctx.userId);
    // 复习用没做过的题
    expect(first.map((x) => x.id)).not.toContain(q.id);
    await answerAll(ctx.userId, review.id, [true], q.estSeconds * 1000);
    const after = await card();
    expect(after.log.map((l) => l.rating)).toEqual(["good", "good"]);
    expect(days(after)).toBeGreaterThan(days(created));

    // 改成做错：替换这次的记录，间隔缩短，卡还在
    const [answered] = (await getSession(ctx.userId, review.id)).questions;
    await overrideScore(ctx.userId, answered.result!.attemptId, 0);
    const wrong = await card();
    expect(wrong.log.map((l) => l.rating)).toEqual(["good", "again"]);
    expect(days(wrong)).toBeLessThan(days(after));
  });

  it("错题攻克后建卡，复习用变式题；复习做错就回到强化", async () => {
    const ctx = await createTestGoal(queue);
    await practise(ctx, ctx.points[0].id, [false], ["judge"]);
    const load = async () => (await listMistakes(ctx.userId, {}))[0].mistake;
    const m = await load();
    for (let i = 0; i < 3; i++) {
      const s = await startTraining(ctx.userId, [m.id]);
      await queue.drain();
      await answerAll(ctx.userId, s.id, [true]);
    }
    expect(await load()).toMatchObject({ status: "mastered" });
    const where = and(
      eq(reviewCards.goalId, ctx.goalId),
      eq(reviewCards.targetType, "mistake"),
      eq(reviewCards.targetId, m.id),
    );
    const [card] = await getDb().select().from(reviewCards).where(where);
    expect(card.log).toHaveLength(1);
    await getDb()
      .update(reviewCards)
      .set({ dueAt: later(-1) })
      .where(where);

    const review = await startReview(ctx.userId, ctx.goalId, [card.id]);
    await queue.drain();
    const [q] = await answerAll(ctx.userId, review.id, [false]);
    expect(q).toMatchObject({ variantOf: m.questionId, variantLevel: "variant" });
    expect((await load()).status).toBe("training");
    const [after] = await getDb().select().from(reviewCards).where(where);
    expect(after.log.map((l) => l.rating)).toEqual(["good", "again"]);
    // 正在强化的错题不再排复习
    expect(await dueCards(ctx.userId, ctx.goalId, later(30))).not.toContainEqual(
      expect.objectContaining({ id: card.id }),
    );
  });
});

describe("摸底测试", () => {
  const run = async (correct: (difficulty: number) => boolean) => {
    const ctx = await createTestGoal(queue);
    const { id } = await startPlacement(ctx.userId, ctx.goalId);
    await queue.drain();
    expect(await startPlacement(ctx.userId, ctx.goalId)).toEqual({ id });
    const difficulties: number[] = [];
    for (let i = 0; i < 40; i++) {
      const s = await getSession(ctx.userId, id);
      const open = s.questions.find((q) => !q.result);
      if (!open) break;
      const q = (await loadQuestions(id, ctx.userId)).find((x) => x.id === open.id)!;
      if (!i) await expect(nextHint(ctx.userId, id, q.id)).rejects.toThrow("不提供提示");
      difficulties.push(q.difficulty);
      await submitAnswer(ctx.userId, id, {
        questionId: q.id,
        answer: answerFor(q, correct(q.difficulty)),
        durationMs: 1000,
      });
      await queue.drain();
    }
    await finishSession(ctx.userId, id);
    const mastery = await loadMastery(ctx.goalId);
    const avg = [...mastery.values()].reduce((s, m) => s + m.mastery, 0) / mastery.size;
    return { ...ctx, id, difficulties, avg };
  };

  it("基础好和基础差的结果明显不同，每个模块都测到，做错不进错题本", async () => {
    const good = await run(() => true);
    const bad = await run(() => false);
    expect(good.avg).toBeGreaterThan(bad.avg + 0.2);
    for (const r of [good, bad]) {
      expect(r.difficulties.length).toBeLessThanOrEqual(25);
      const summary = await placementSummary(r.userId, r.id, r.goalId);
      expect(summary.modules).toHaveLength(3);
      for (const m of summary.modules) expect(m.right.length + m.wrong.length).toBeGreaterThan(0);
    }
    expect(
      await getDb().select().from(mistakes).where(eq(mistakes.goalId, bad.goalId)),
    ).toHaveLength(0);
  });

  /** 只测一个知识点的摸底：先按练习做完，再改成摸底 */
  const placeOne = async (
    ctx: { userId: string; goalId: string },
    kpId: string,
    correct: boolean,
  ) => {
    const db = getDb();
    await practise(ctx, kpId, [correct], ["single"]);
    await db.delete(mistakes).where(eq(mistakes.goalId, ctx.goalId));
    await db
      .update(practiceSessions)
      .set({ mode: "placement" })
      .where(eq(practiceSessions.goalId, ctx.goalId));
    const [a] = await db.select().from(attempts).where(eq(attempts.goalId, ctx.goalId));
    return a;
  };
  const lessonsIn = (p: Awaited<ReturnType<typeof getTodayPlan>>) =>
    p.tasks.filter((t) => t.type === "lesson").map((t) => t.title);

  it("会的课不再安排，也不计入剩余时间；改分后会重新安排", async () => {
    const ctx = await createTestGoal(queue);
    const before = await getTodayPlan(ctx.userId, ctx.goalId);
    expect(before.suggestPlacement).toBe(true);
    // 做对第一课里靠后的知识点，它的前置也算会，整课就都会了
    const list = await listLessons(ctx.goalId);
    const first = list.find((l) => l.title === lessonsIn(before)[0])!;
    const lastPoint = first.kpIds.find(
      (id) => !ctx.edges.some((x) => x.from === id && first.kpIds.includes(x.to)),
    )!;
    const a = await placeOne(ctx, lastPoint, true);
    const after = await getTodayPlan(ctx.userId, ctx.goalId);
    expect(after.suggestPlacement).toBe(false);
    expect(lessonsIn(after)).not.toContain(first.title);
    expect(after.tasks.length).toBeGreaterThan(0);
    expect(after.feasibility!.needed).toBeLessThan(before.feasibility!.needed);
    // 已经按结果排过，再打开不会重排
    const again = await getTodayPlan(ctx.userId, ctx.goalId);
    expect(again.tasks.map((t) => t.id)).toEqual(after.tasks.map((t) => t.id));

    // 改成 0 分，相当于没做对
    await overrideScore(ctx.userId, a.id, 0);
    await queue.drain();
    await replan(ctx.userId, ctx.goalId);
    expect(lessonsIn(await getTodayPlan(ctx.userId, ctx.goalId))).toContain(first.title);
  });

  it("没做对的课优先安排，并说明理由；不先安排练习", async () => {
    const ctx = await createTestGoal(queue);
    const before = await getTodayPlan(ctx.userId, ctx.goalId);
    const list = await listLessons(ctx.goalId);
    const lesson = list.find((l) => l.title === lessonsIn(before).at(-1))!;
    await placeOne(ctx, lesson.kpIds[0], false);
    const after = await getTodayPlan(ctx.userId, ctx.goalId);
    expect(after.tasks[0]).toMatchObject({ type: "lesson", title: lesson.title });
    expect(after.tasks[0].reason).toContain("摸底时没做对");
    expect(after.tasks.some((t) => t.type === "practice")).toBe(false);
  });
});

describe("每日计划", () => {
  it("新目标只排前置已具备的新课，总时长不超过设定；重复打开不会重复生成", async () => {
    const ctx = await createTestGoal(queue);
    const [a, b] = await Promise.all([
      getTodayPlan(ctx.userId, ctx.goalId),
      getTodayPlan(ctx.userId, ctx.goalId),
    ]);
    expect(a.tasks.map((t) => t.id).sort()).toEqual(b.tasks.map((t) => t.id).sort());
    expect(a.tasks.length).toBeGreaterThan(0);
    expect(a.tasks.every((t) => t.type === "lesson" && t.reason)).toBe(true);
    expect(a.tasks.reduce((s, t) => s + t.estMinutes, 0)).toBeLessThanOrEqual(60);
    expect(a.tasks[0].reason).toMatch(/占考试约 \d+ 分/);
    // 图谱里的第一课没有前置
    const list = await getDb().select().from(lessons).where(eq(lessons.goalId, ctx.goalId));
    const { url } = await startTask(ctx.userId, a.tasks[0].id);
    const first = list.find((l) => url === `/lessons/${l.id}`)!;
    await openLesson(ctx.userId, first.id);
    await queue.drain();
    await setLessonCompleted(ctx.userId, first.id, true);
    const after = await getTodayPlan(ctx.userId, ctx.goalId);
    expect(after.tasks[0]).toMatchObject({ done: true });
  });

  it("没有前置关系的知识点（如导入的）等同模块前面的学完再排", async () => {
    const ctx = await createTestGoal(queue);
    await getDb().delete(kpEdges).where(eq(kpEdges.syllabusId, ctx.syllabusId));
    await getTodayPlan(ctx.userId, ctx.goalId);
    const planned = await getDb()
      .select()
      .from(dailyTasks)
      .where(eq(dailyTasks.goalId, ctx.goalId));
    const links = await getDb()
      .select({ lessonId: lessonKps.lessonId, kpId: lessonKps.kpId })
      .from(lessonKps)
      .innerJoin(lessons, eq(lessonKps.lessonId, lessons.id))
      .where(eq(lessons.goalId, ctx.goalId));
    const firsts = new Set(ctx.modules.map((m) => m.points[0].id));
    const allowed = links.filter((l) => firsts.has(l.kpId)).map((l) => l.lessonId);
    expect(planned.length).toBeGreaterThan(0);
    expect(planned.every((t) => allowed.includes(t.payload.lessonId!))).toBe(true);
  });

  it("到期复习、错题强化和薄弱点都排进来，时间一到就停", async () => {
    const ctx = await createTestGoal(queue);
    await practise(ctx, ctx.points[0].id, [true, true, true, true]);
    await practise(ctx, ctx.points[1].id, [false, false, false], ["single", "judge", "fill"]);
    const plan = await getTodayPlan(ctx.userId, ctx.goalId, { now: later(5) });
    const types = plan.tasks.map((t) => t.type);
    expect(types).toContain("review");
    expect(types).toContain("mistake");
    expect(plan.tasks.reduce((s, t) => s + t.estMinutes, 0)).toBeLessThanOrEqual(60);
    expect(plan.tasks.find((t) => t.type === "review")!.reason).toMatch(/保持率约 \d+%/);
  });

  it("开始错题任务后能继续，做完显示完成；内容已做完的任务自动移除", async () => {
    const ctx = await createTestGoal(queue);
    await practise(ctx, ctx.points[0].id, [false], ["judge"]);
    const find = async () =>
      (await getTodayPlan(ctx.userId, ctx.goalId)).tasks.find((t) => t.type === "mistake")!;
    const task = await find();
    const { url } = await startTask(ctx.userId, task.id);
    expect(await startTask(ctx.userId, task.id)).toEqual({ url });
    expect(await find()).toMatchObject({ started: true, done: false });
    const sessionId = url!.split("/").at(-1)!;
    await queue.drain();
    await answerAll(ctx.userId, sessionId, [true]);
    await finishSession(ctx.userId, sessionId);
    expect(await find()).toMatchObject({ done: true });

    // 另一份计划里的错题在别处已经攻克
    await getDb().update(dailyTasks).set({ sessionId: null }).where(eq(dailyTasks.id, task.id));
    await getDb()
      .update(mistakes)
      .set({
        stage: "done",
        status: "mastered",
        events: (["similar", "similar", "variant", "transfer"] as const).map((level) => ({
          type: "answer",
          attemptId: "x",
          level,
          correct: true,
          date: "2026-01-01",
        })),
      })
      .where(eq(mistakes.goalId, ctx.goalId));
    expect(await find()).toMatchObject({ started: false, done: true });
    expect(await startTask(ctx.userId, task.id)).toEqual({ url: null });
  });

  it("非学习日不安排，可以手动安排；没完成的内容第二天重新参与排序", async () => {
    const all = await createTestGoal(queue);
    const today = await getTodayPlan(all.userId, all.goalId);
    const tomorrow = await getTodayPlan(all.userId, all.goalId, { now: later(1) });
    expect(tomorrow.tasks[0].title).toBe(today.tasks[0].title);
    expect(tomorrow.tasks.reduce((s, t) => s + t.estMinutes, 0)).toBeLessThanOrEqual(60);

    const weekdayNow = new Date(`${today.date}T00:00:00Z`).getUTCDay() || 7;
    const ctx = await createTestGoal(queue, { studyDays: [(weekdayNow % 7) + 1] });
    expect(await getTodayPlan(ctx.userId, ctx.goalId)).toMatchObject({ rest: true, tasks: [] });
    await replan(ctx.userId, ctx.goalId);
    const manual = await getTodayPlan(ctx.userId, ctx.goalId);
    expect(manual.rest).toBe(false);
    expect(manual.tasks.length).toBeGreaterThan(0);
  });

  it("考前时间不够时提示；考试已过不再安排；冲刺期不排新课", async () => {
    const ctx = await createTestGoal(queue, { dailyMinutes: 10 });
    const set = (days: number, age = 0) =>
      getDb()
        .update(goals)
        .set({ examDate: later(days).toISOString().slice(0, 10), createdAt: later(-age) })
        .where(eq(goals.id, ctx.goalId));
    await set(3);
    const plan = await getTodayPlan(ctx.userId, ctx.goalId);
    expect(plan.feasibility).toMatchObject({ ok: false });
    expect(plan.feasibility!.dailyNeeded).toBeGreaterThan(10);
    expect(plan.feasibility!.coverage).toBeLessThan(100);

    await set(5, 95);
    await getDb().delete(dailyTasks).where(eq(dailyTasks.goalId, ctx.goalId));
    expect(await getTodayPlan(ctx.userId, ctx.goalId)).toMatchObject({
      phase: "冲刺期",
      tasks: [],
    });
    await set(-2, 95);
    expect(await getTodayPlan(ctx.userId, ctx.goalId)).toMatchObject({ over: true, tasks: [] });
  });

  it("连续学习天数按作答和学完的课计算", async () => {
    const ctx = await createTestGoal(queue);
    expect(await studyStreak(ctx.userId)).toBe(0);
    await practise(ctx, ctx.points[0].id, [true], ["judge"]);
    expect(await studyStreak(ctx.userId)).toBe(1);
    expect(await studyStreak(ctx.userId, later(1))).toBe(1);
    expect(await studyStreak(ctx.userId, later(2))).toBe(0);
    const s = await getDb()
      .select()
      .from(practiceSessions)
      .where(eq(practiceSessions.goalId, ctx.goalId));
    expect(s).toHaveLength(1);
  });
});
