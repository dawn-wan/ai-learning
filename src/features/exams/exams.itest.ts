import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db";
import {
  attempts,
  dailyTasks,
  examBlueprints,
  generationJobs,
  goals,
  mistakes,
  practiceSessions,
  questions,
} from "@/db/schema";
import { retryJob } from "@/features/jobs/service";
import { getTodayPlan, startTask } from "@/features/plan/service";
import { overrideScore } from "@/features/practice/grading";
import {
  finishSession,
  getSession,
  listSessions,
  nextHint,
  startPractice,
  submitAnswer,
} from "@/features/practice/service";
import { loadMastery } from "@/features/progress/queries";
import { voidQuestion } from "@/features/questions/reports";
import { clearMocks, setMock } from "@/llm/adapters/mock";
import { gatewayConfig } from "@/llm/gateway";
import { questionSolve } from "@/llm/tasks/question";
import { createTestGoal } from "@/test-goal";
import { answerAll, answerFor } from "@/test-practice";
import { createTestQueue } from "@/worker/test-queue";
import { getBlueprint, listBlueprints, requestBlueprint, updateBlueprint } from "./blueprints";
import { createExam, discardExam, missingCount } from "./paper";
import { loadReport, predictFrom } from "./report";
import { loadTargetGap } from "./target";
import {
  getExam,
  listExams,
  requestGrade,
  saveDrafts,
  startExam,
  submitExam,
  submitOverdue,
} from "./service";

const questionSolveMock = (input: unknown) =>
  questionSolve.mock(input as Parameters<typeof questionSolve.mock>[0]);

const queue = createTestQueue();
beforeAll(() => void (gatewayConfig.backoffMs = 0));
afterEach(clearMocks);
afterAll(closeDb);

type Ctx = Awaited<ReturnType<typeof createTestGoal>> & { blueprintId: string };

/** 建好目标和一份确认过的蓝图（3 单选 + 1 填空 + 1 解答，共 37 分）。 */
async function setup(): Promise<Ctx> {
  const ctx = await createTestGoal(queue);
  await requestBlueprint(ctx.userId, ctx.goalId);
  await queue.drain();
  const [b] = await listBlueprints(ctx.goalId);
  await updateBlueprint(ctx.userId, b.id, {
    name: b.name,
    durationMin: b.durationMin,
    sections: b.sections,
    confirmed: true,
  });
  return { ...ctx, blueprintId: b.id };
}

async function paper(ctx: Ctx) {
  const { id } = await createExam(ctx.userId, ctx.blueprintId);
  await queue.drain();
  return id;
}

const rowOf = async (id: string) =>
  (await getDb().select().from(practiceSessions).where(eq(practiceSessions.id, id)))[0];

const setDeadline = (id: string, seconds: number) =>
  getDb()
    .update(practiceSessions)
    .set({ deadlineAt: sql`now() + make_interval(secs => ${seconds})` })
    .where(eq(practiceSessions.id, id));

/** 按 outcomes 作答并交卷，null 表示空着。 */
async function sit(ctx: Ctx, id: string, outcomes: (boolean | null)[]) {
  const exam = await startExam(ctx.userId, id);
  const list = await getDb()
    .select()
    .from(questions)
    .where(
      inArray(
        questions.id,
        exam.questions.map((q) => q.id),
      ),
    );
  await saveDrafts(ctx.userId, id, {
    answers: exam.questions.map((q, i) => ({
      questionId: q.id,
      answer:
        outcomes[i] === null
          ? null
          : answerFor(
              list.find((x) => x.id === q.id)!,
              outcomes[i] ?? true,
            ),
      durationMs: 60_000 * (i + 1),
      flagged: false,
    })),
  });
  await submitExam(ctx.userId, id);
  await queue.drain();
  return exam.questions;
}

describe("考试蓝图", () => {
  it("AI 起草后要先核对；没有确认不能组卷", async () => {
    const ctx = await createTestGoal(queue);
    await requestBlueprint(ctx.userId, ctx.goalId);
    await queue.drain();
    const [b] = await listBlueprints(ctx.goalId);
    expect(b.confirmed).toBe(false);
    expect(b.note).toContain("和目标里填写的满分 150 不同");
    await expect(createExam(ctx.userId, b.id)).rejects.toThrow("确认");
  });

  it("各题分值合计和总分不一致时，让模型重写", async () => {
    const ctx = await createTestGoal(queue);
    let calls = 0;
    setMock("blueprint_draft", () => ({
      name: "卷子",
      durationMin: 60,
      totalScore: calls++ ? 10 : 12,
      sections: [{ name: "单选", type: "single", scores: [5, 5], easiest: 4, hardest: 2 }],
      note: "",
    }));
    await requestBlueprint(ctx.userId, ctx.goalId);
    await queue.drain();
    expect(calls).toBe(2);
    // 难度写反时自动调整
    expect((await listBlueprints(ctx.goalId))[0].sections[0]).toMatchObject({ from: 2, to: 4 });
  });
});

describe("组卷", () => {
  it("题数、分值、总分和蓝图一致，缺的题自动补，只用通过校验的题", async () => {
    const ctx = await setup();
    const b = await getBlueprint(ctx.userId, ctx.blueprintId);
    expect(await missingCount(ctx.userId, b)).toBe(5);
    // 头两道题第一次解出来的结果不对，第二次才对：会标为存疑，不能进卷子
    const seen = new Set<string>();
    setMock("question_solve", (input) => {
      const { stem } = input as { stem: string };
      const first = !seen.has(stem) && seen.size < 2;
      seen.add(stem);
      const right = questionSolveMock(input) as object;
      return first ? { ...right, answerable: false, problem: "条件不足" } : right;
    });
    const id = await paper(ctx);
    const row = await rowOf(id);
    expect(row.status).toBe("active");
    expect(row.items.map((i) => [i.section, i.type, i.score])).toEqual(
      b.sections.flatMap((s) => s.scores.map((score) => [s.name, s.type, score])),
    );
    const list = await getDb()
      .select()
      .from(questions)
      .where(
        inArray(
          questions.id,
          row.items.map((i) => i.questionId!),
        ),
      );
    expect(list).toHaveLength(5);
    expect(list.every((q) => q.verifyStatus === "verified")).toBe(true);
    const all = await getDb().select().from(questions).where(eq(questions.userId, ctx.userId));
    expect(all.some((q) => q.verifyStatus === "doubtful")).toBe(true);
  });

  it("近 30 天做过的题不出现，更早做过的可以再考", async () => {
    const ctx = await setup();
    const first = await paper(ctx);
    await sit(ctx, first, [true]);
    const used = (await rowOf(first)).items.map((i) => i.questionId!);
    const second = await paper(ctx);
    const next = (await rowOf(second)).items.map((i) => i.questionId!);
    expect(next.some((q) => used.includes(q))).toBe(false);
    await discardExam(ctx.userId, second);

    // 其余的题作废，只剩 31 天前做过的
    await getDb()
      .update(questions)
      .set({ verifyStatus: "voided" })
      .where(inArray(questions.id, next));
    const b = await getBlueprint(ctx.userId, ctx.blueprintId);
    await getDb()
      .update(attempts)
      .set({ submittedAt: sql`now() - interval '29 days'` })
      .where(eq(attempts.sessionId, first));
    expect(await missingCount(ctx.userId, b)).toBe(5);
    await getDb()
      .update(attempts)
      .set({ submittedAt: sql`now() - interval '31 days'` })
      .where(eq(attempts.sessionId, first));
    expect(await missingCount(ctx.userId, b)).toBeLessThan(5);
  });

  it("没考完的卷子只有一张，里面的题不会在练习里出现；没开始可以放弃", async () => {
    const ctx = await setup();
    const [a, b] = await Promise.all([
      createExam(ctx.userId, ctx.blueprintId),
      createExam(ctx.userId, ctx.blueprintId),
    ]);
    expect(a.id).toBe(b.id);
    await queue.drain();
    const { items } = await rowOf(a.id);
    const single = items.find((i) => i.type === "single")!;
    const { id } = await startPractice(ctx.userId, {
      goalId: ctx.goalId,
      kpIds: [single.kpId],
      count: 1,
      difficulty: single.difficulty,
      types: ["single"],
    });
    await queue.drain();
    expect((await getSession(ctx.userId, id)).questions[0].id).not.toBe(single.questionId);

    await discardExam(ctx.userId, a.id);
    expect(await rowOf(a.id)).toBeUndefined();
    const c = await paper(ctx);
    await startExam(ctx.userId, c);
    await expect(discardExam(ctx.userId, c)).rejects.toThrow("已经开始");
  });

  it("一直出不出合格的题时报错，已有的题保留，重试后能完成", async () => {
    const ctx = await setup();
    setMock("question_solve", () => {
      throw new Error("模型不可用");
    });
    const { id } = await createExam(ctx.userId, ctx.blueprintId);
    await queue.drain();
    expect((await rowOf(id)).status).toBe("preparing");
    const [job] = await getDb()
      .select()
      .from(generationJobs)
      .where(and(eq(generationJobs.userId, ctx.userId), eq(generationJobs.type, "exam_prepare")));
    expect(job.status).toBe("failed");
    clearMocks();
    await retryJob(ctx.userId, job.id);
    await queue.drain();
    expect((await getExam(ctx.userId, id)).status).toBe("ready");
  });
});

describe("考试过程", () => {
  it("开始前看不到题；考试中没有答案和提示，练习的接口都不能用", async () => {
    const ctx = await setup();
    const id = await paper(ctx);
    expect((await getExam(ctx.userId, id)).questions).toEqual([]);
    const exam = await startExam(ctx.userId, id);
    expect(exam.questions).toHaveLength(5);
    expect(exam.questions.map((q) => q.score)).toEqual([5, 5, 5, 5, 17]);
    const sent = JSON.stringify(exam);
    for (const secret of ["steps", "rubric", "hints", "mistake", '"answer"', "移项时没有变号"]) {
      expect(sent).not.toContain(secret);
    }
    const q = exam.questions[0].id;
    await expect(getSession(ctx.userId, id)).rejects.toThrow("还没有交卷");
    await expect(nextHint(ctx.userId, id, q)).rejects.toThrow("模考中");
    await expect(finishSession(ctx.userId, id)).rejects.toThrow("交卷");
    await expect(
      submitAnswer(ctx.userId, id, {
        questionId: q,
        answer: { kind: "giveup" },
        durationMs: 0,
      }),
    ).rejects.toThrow("模考中");
  });

  it("作答可以反复修改，刷新后还在；重新打开不会重新计时", async () => {
    const ctx = await setup();
    const id = await paper(ctx);
    const exam = await startExam(ctx.userId, id);
    const [q1, q2] = exam.questions;
    const save = (questionId: string, key: string | null, flagged = false) =>
      saveDrafts(ctx.userId, id, {
        answers: [
          {
            questionId,
            answer: key ? { kind: "choice", keys: [key] } : null,
            durationMs: 1000,
            flagged,
          },
        ],
      });
    // 两道题同时保存，互不覆盖
    await Promise.all([save(q1.id, "A"), save(q2.id, "B", true)]);
    await save(q1.id, "C");
    await setDeadline(id, 600);
    const again = await startExam(ctx.userId, id);
    expect(again.remainingMs!).toBeLessThanOrEqual(600_000);
    expect(again.remainingMs!).toBeGreaterThan(590_000);
    expect(again.drafts[q1.id].answer).toEqual({ kind: "choice", keys: ["C"] });
    expect(again.drafts[q2.id]).toMatchObject({ flagged: true });
    await expect(
      saveDrafts(ctx.userId, id, {
        answers: [
          {
            questionId: q1.id,
            answer: { kind: "judge", value: true },
            durationMs: 0,
            flagged: false,
          },
        ],
      }),
    ).rejects.toThrow("不符");
  });

  it("到时间后不能再作答，自动交卷；交卷时间按截止时间算，重复交卷只算一次", async () => {
    const ctx = await setup();
    const id = await paper(ctx);
    const exam = await startExam(ctx.userId, id);
    const answers = [
      {
        questionId: exam.questions[0].id,
        answer: { kind: "choice" as const, keys: ["A"] },
        durationMs: 5000,
        flagged: false,
      },
    ];
    // 刚过截止时间的几秒内，路上的保存请求仍然有效
    await setDeadline(id, -3);
    await saveDrafts(ctx.userId, id, { answers });
    expect((await getExam(ctx.userId, id)).status).toBe("running");
    await setDeadline(id, -60);
    await expect(saveDrafts(ctx.userId, id, { answers })).rejects.toThrow("已经结束");
    await submitOverdue();
    const row = await rowOf(id);
    expect(row.status).toBe("submitted");
    expect(row.submittedAt).toEqual(row.deadlineAt);
    await Promise.all([submitExam(ctx.userId, id), submitExam(ctx.userId, id)]);
    const rows = await getDb().select().from(attempts).where(eq(attempts.sessionId, id));
    expect(rows).toHaveLength(5);
    expect(rows.filter((r) => r.answer.kind === "giveup")).toHaveLength(4);
  });

  it("一题没答算弃考，不影响掌握度和错题本", async () => {
    const ctx = await setup();
    const id = await paper(ctx);
    await startExam(ctx.userId, id);
    await submitExam(ctx.userId, id);
    await queue.drain();
    expect((await loadReport(ctx.userId, id)).abandoned).toBe(true);
    expect((await loadMastery(ctx.goalId)).size).toBe(0);
    expect((await listExams(ctx.userId, ctx.goalId))[0].result).toBeNull();
  });
});

describe("考试报告", () => {
  it("各部分之和等于总分；解答题按蓝图分值批改；做错的进错题本和掌握度", async () => {
    const ctx = await setup();
    const id = await paper(ctx);
    const list = await sit(ctx, id, [true, false, null, true, true]);
    const r = await loadReport(ctx.userId, id);
    const add = (x: { score: number }[]) => x.reduce((s, p) => s + p.score, 0);
    expect([r.score, r.max, r.pending, r.unanswered]).toEqual([27, 37, 0, 1]);
    expect(add(r.sections)).toBe(r.score);
    expect(add(r.modules)).toBe(r.score);
    expect(r.sections.map((s) => [s.name, s.score, s.max])).toEqual([
      ["单选题", 5, 15],
      ["填空题", 5, 5],
      ["解答题", 17, 17],
    ]);
    expect(r.usedMin).toBe(15);
    expect(r.lost).toBe(10);
    expect(r.causes.reduce((s, c) => s + c.lost, 0)).toBe(10);
    expect(r.weak.length).toBeGreaterThan(0);
    expect(r.summary).toMatchObject({ source: "model", outdated: false });
    expect(r.summary!.overview).toContain("总分 27 / 37");

    // 逐题解析里的评分点已经换算成 17 分
    const session = await getSession(ctx.userId, id);
    const solve = session.questions.at(-1)!;
    expect(solve.maxScore).toBe(17);
    const { rubric } = solve.result!.solution;
    expect(rubric.reduce((s, x) => s + x.score, 0)).toBe(17);
    expect(solve.result!.grading!.items.reduce((s, x) => s + x.maxScore, 0)).toBe(17);

    const wrong = await getDb().select().from(mistakes).where(eq(mistakes.goalId, ctx.goalId));
    expect(wrong.map((m) => m.questionId).sort()).toEqual([list[1].id, list[2].id].sort());
    expect(wrong.every((m) => m.cause)).toBe(true);
    expect((await loadMastery(ctx.goalId)).size).toBeGreaterThan(0);
    expect((await listSessions(ctx.goalId)).some((s) => s.id === id)).toBe(false);
  });

  it("改分和作废后报告跟着变，点评提示需要重写", async () => {
    const ctx = await setup();
    const id = await paper(ctx);
    const list = await sit(ctx, id, [true, false, true, true, true]);
    const [row] = await getDb()
      .select()
      .from(attempts)
      .where(and(eq(attempts.sessionId, id), eq(attempts.questionId, list[1].id)));
    await overrideScore(ctx.userId, row.id, 5);
    let r = await loadReport(ctx.userId, id);
    expect([r.score, r.max, r.summary!.outdated]).toEqual([37, 37, true]);
    await voidQuestion(ctx.userId, list[0].id);
    r = await loadReport(ctx.userId, id);
    expect([r.score, r.max, r.voided]).toEqual([32, 32, 1]);
  });

  it("批改失败可以继续，已经批过的不重复；点评数字不对时改用统计文字", async () => {
    const ctx = await setup();
    const id = await paper(ctx);
    setMock("grade_subjective", () => {
      throw new Error("模型不可用");
    });
    await sit(ctx, id, [true]);
    let r = await loadReport(ctx.userId, id);
    expect([r.pending, r.score, r.summary]).toEqual([1, 20, null]);
    expect((await listExams(ctx.userId, ctx.goalId))[0].result!.complete).toBe(false);
    clearMocks();
    setMock("exam_summary", () => ({ overview: "你能考 999 分。", suggestions: ["加油"] }));
    await requestGrade(ctx.userId, id);
    await queue.drain();
    r = await loadReport(ctx.userId, id);
    expect([r.pending, r.score]).toEqual([0, 37]);
    expect(r.summary!.source).toBe("stats");
    expect(r.summary!.overview).not.toContain("999");
  });

  it("少于 2 次模考不预测；满分太低的小卷子不计入", async () => {
    const ctx = await setup();
    await sit(ctx, await paper(ctx), [true]);
    const one = predictFrom(await listExams(ctx.userId, ctx.goalId), 40)!;
    expect([one.range, one.needed]).toEqual([null, 1]);
    await sit(ctx, await paper(ctx), [true, false]);
    const exams = await listExams(ctx.userId, ctx.goalId);
    expect(predictFrom(exams, 40)!.range).toMatchObject({ count: 2, high: 40 });
    expect(predictFrom(exams, 150)!.count).toBe(0);

    // 预测分的上限够不到目标分时才提醒
    const goal = { ...ctx.goal, spec: { ...ctx.goal.spec, totalScore: 40 } };
    const gap = (targetScore: number | null) => loadTargetGap(ctx.userId, { ...goal, targetScore });
    expect(await gap(40)).toBeNull();
    expect(await gap(null)).toBeNull();
    const short = await gap(45);
    expect(short).toMatchObject({ target: 45, high: 40, short: 5 });
    expect(short!.weak.length).toBeLessThanOrEqual(3);
    expect(predictFrom(exams, null)).toBeNull();
  });
});

describe("每日计划里的考试", () => {
  const later = (days: number) => new Date(Date.now() + days * 86_400_000);
  /** 把目标改到某个阶段：已经过了 age 天，还剩 days 天。 */
  const phase = (goalId: string, age: number, days: number) =>
    getDb()
      .update(goals)
      .set({ createdAt: later(-age), examDate: later(days).toISOString().slice(0, 10) })
      .where(eq(goals.id, goalId));
  const clear = (goalId: string) => getDb().delete(dailyTasks).where(eq(dailyTasks.goalId, goalId));

  it("强化期每周模考：没有蓝图时提醒，确认后排入，考完当天完成、隔 7 天再安排", async () => {
    const ctx = await setup();
    await phase(ctx.goalId, 70, 30);
    await getDb()
      .update(examBlueprints)
      .set({ confirmed: false })
      .where(eq(examBlueprints.id, ctx.blueprintId));
    const before = await getTodayPlan(ctx.userId, ctx.goalId);
    expect(before.phase).toBe("强化期");
    expect(before.needBlueprint).toBe(true);
    expect(before.tasks.some((t) => t.type === "exam")).toBe(false);

    await getDb()
      .update(examBlueprints)
      .set({ confirmed: true })
      .where(eq(examBlueprints.id, ctx.blueprintId));
    await clear(ctx.goalId);
    const plan = await getTodayPlan(ctx.userId, ctx.goalId);
    expect(plan.tasks[0]).toMatchObject({ type: "exam", estMinutes: 30, done: false });
    expect(plan.tasks.reduce((s, t) => s + t.estMinutes, 0)).toBeLessThanOrEqual(60);
    const { url } = await startTask(ctx.userId, plan.tasks[0].id);
    const id = url!.split("/").at(-1)!;
    expect(url).toBe(`/exams/${id}`);
    await queue.drain();
    await sit(ctx, id, [true]);
    const exam = (await getTodayPlan(ctx.userId, ctx.goalId)).tasks.find((t) => t.type === "exam");
    expect(exam!.done).toBe(true);

    await clear(ctx.goalId);
    const has = async (days: number) => {
      await clear(ctx.goalId);
      const p = await getTodayPlan(ctx.userId, ctx.goalId, { now: later(days) });
      return p.tasks.some((t) => t.type === "exam");
    };
    expect([await has(6), await has(7)]).toEqual([false, true]);
  });

  it("学习期两周一次阶段小测，只考做过的知识点", async () => {
    const ctx = await createTestGoal(queue);
    const kpIds = ctx.points.slice(0, 4).map((p) => p.id);
    const { id } = await startPractice(ctx.userId, {
      ...{ goalId: ctx.goalId, kpIds, count: 4, difficulty: 3 },
      types: ["single"],
    });
    await queue.drain();
    await answerAll(ctx.userId, id, [true]);
    const stage = async () => {
      await clear(ctx.goalId);
      return (await getTodayPlan(ctx.userId, ctx.goalId)).tasks.find((t) => t.type === "stage");
    };
    expect(await stage()).toBeUndefined();
    await phase(ctx.goalId, 14, 300);
    const task = await stage();
    expect(task).toMatchObject({ estMinutes: 20 });
    const { url } = await startTask(ctx.userId, task!.id);
    await queue.drain();
    const s = await getSession(ctx.userId, url!.split("/").at(-1)!);
    expect([s.mode, s.questions.length]).toEqual(["stage", 10]);
    await answerAll(ctx.userId, s.id, [true]);
    await finishSession(ctx.userId, s.id);
    expect(await stage()).toBeUndefined();
  });
});
