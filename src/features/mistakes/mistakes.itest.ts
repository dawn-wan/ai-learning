import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { kpStatus } from "@/core/mastery";
import { closeDb, getDb } from "@/db";
import { attempts, masteryStates, mistakes, questionKps, questions } from "@/db/schema";
import { overrideScore } from "@/features/practice/grading";
import { getSession, startPractice, submitAnswer } from "@/features/practice/service";
import { recalcMastery } from "@/features/progress/mastery";
import { loadMastery } from "@/features/progress/queries";
import { forceVoid } from "@/features/questions/reports";
import type { QuestionType } from "@/features/questions/types";
import { clearMocks, setMock } from "@/llm/adapters/mock";
import { gatewayConfig } from "@/llm/gateway";
import type { GenerateInput } from "@/llm/tasks/question";
import { questionGenerate } from "@/llm/tasks/question";
import { createTestGoal } from "@/test-goal";
import { answerAll, answerFor, loadQuestions } from "@/test-practice";
import { createTestQueue } from "@/worker/test-queue";
import { listMistakes, markRelearned, startTraining, updateMistake } from "./service";

const queue = createTestQueue();
beforeAll(() => void (gatewayConfig.backoffMs = 0));
afterEach(clearMocks);
afterAll(closeDb);

async function setup(types: QuestionType[], outcomes: boolean[]) {
  const ctx = await createTestGoal(queue);
  const kp = ctx.points[1];
  const { id } = await startPractice(ctx.userId, {
    goalId: ctx.goalId,
    kpIds: [kp.id],
    count: types.length,
    difficulty: 3,
    types,
  });
  await queue.drain();
  const list = outcomes.length ? await answerAll(ctx.userId, id, outcomes) : [];
  await queue.drain();
  const load = async () => (await listMistakes(ctx.userId, {})).map((r) => r.mistake);
  return { ...ctx, kp, sessionId: id, list, load };
}

describe("掌握度", () => {
  it("连对 4 题达到掌握，和设计文档的验算一致", async () => {
    const { goalId, kp } = await setup(["single", "judge", "fill", "single"], [true]);
    const s = (await loadMastery(goalId)).get(kp.id)!;
    expect(s.mastery).toBeCloseTo(0.862, 3);
    expect(s.e).toBeCloseTo(3.44, 2);
    expect(s).toMatchObject({ status: "mastered", attemptCount: 4, everMastered: true });
  });

  it("逐次更新和从头重放一致；作废一题后重算正确", async () => {
    const { userId, goalId, kp, list } = await setup(
      ["single", "judge", "fill", "single"],
      [true, false, true, true],
    );
    const read = async () => {
      const [row] = await getDb()
        .select()
        .from(masteryStates)
        .where(and(eq(masteryStates.goalId, goalId), eq(masteryStates.kpId, kp.id)));
      return [row.a, row.b, row.e, row.attemptCount];
    };
    const incremental = await read();
    await getDb().delete(masteryStates).where(eq(masteryStates.goalId, goalId));
    await recalcMastery(userId, goalId, [kp.id]);
    expect(await read()).toEqual(incremental);

    await forceVoid(userId, list[1].id);
    const [a, , e, n] = await read();
    expect(n).toBe(3);
    // 剩下连对 3 题
    expect(a / (a + 1 * 0.9 ** 3)).toBeCloseTo(0.825, 3);
    expect(e).toBeCloseTo(2.71, 2);
  });

  it("改分后掌握度和错题同步变化", async () => {
    const { userId, goalId, kp, sessionId, load } = await setup(["judge"], [false]);
    expect(await load()).toHaveLength(1);
    const before = (await loadMastery(goalId)).get(kp.id)!.mastery;
    const [q] = (await getSession(userId, sessionId)).questions;
    await overrideScore(userId, q.result!.attemptId, 5);
    expect(await load()).toHaveLength(0);
    expect((await loadMastery(goalId)).get(kp.id)!.mastery).toBeGreaterThan(before);
  });

  it("错因定位到前置知识点时，前置承担主要影响", async () => {
    const ctx = await createTestGoal(queue);
    const [prereq, kp] = ctx.points;
    let role = "";
    setMock("error_diagnose", (i) => {
      const { points } = i as { points: { code: string; name: string; role: string }[] };
      const p = points.find((x) => x.name === prereq.name)!;
      role = p.role;
      return { analysis: "前面没学好", cause: "prerequisite", pointCode: p.code };
    });
    const { id } = await startPractice(ctx.userId, {
      goalId: ctx.goalId,
      kpIds: [kp.id],
      count: 2,
      difficulty: 3,
      types: ["fill"],
    });
    await queue.drain();
    await answerAll(ctx.userId, id, [false]);
    const before = (await loadMastery(ctx.goalId)).get(kp.id)!;
    expect(kpStatus(before, false)).toBe("weak");
    await queue.drain();
    expect(role).toBe("前置知识");
    const after = await loadMastery(ctx.goalId);
    expect(after.get(prereq.id)).toMatchObject({ status: "weak" });
    // 本题知识点只承担 0.3
    expect(after.get(kp.id)!.e).toBeCloseTo(before.e * 0.3, 5);
  });
});

describe("错题和错因", () => {
  it("选项绑定的错因直接给出，不调用模型；填空由模型分析", async () => {
    let called = 0;
    setMock("error_diagnose", () => {
      called++;
      return { analysis: "把 11 写成了 1", cause: "careless", pointCode: "K1" };
    });
    const { load, list, sessionId, userId } = await setup(["single", "fill"], [false]);
    const rows = await load();
    const single = rows.find((m) => m.questionId === list[0].id)!;
    const chosen = list[0].options.find(
      (o) => o.key !== (list[0].answer as { keys: string[] }).keys[0],
    )!;
    expect(single).toMatchObject({
      cause: chosen.cause,
      causeSource: "option",
      analysis: chosen.mistake,
    });
    const fill = rows.find((m) => m.questionId === list[1].id)!;
    expect(fill).toMatchObject({ cause: "careless", causeSource: "model" });
    expect(called).toBe(1);
    const s = await getSession(userId, sessionId);
    expect(s.questions[1].result!.mistake).toMatchObject({
      analysis: "把 11 写成了 1",
      jobId: null,
    });
  });

  it("用户修改后，模型结果不再覆盖；筛选可用", async () => {
    const { userId, goalId, kp } = await setup(["fill"], []);
    const { id } = await startPractice(userId, {
      goalId,
      kpIds: [kp.id],
      count: 1,
      difficulty: 3,
      types: ["fill"],
    });
    await queue.drain();
    await answerAll(userId, id, [false]);
    // 分析任务还在排队时，用户先改了
    const [{ mistake }] = await listMistakes(userId, {});
    await updateMistake(userId, mistake.id, { cause: "reading", analysis: "看错了题" });
    await queue.drain();
    const [{ mistake: after }] = await listMistakes(userId, { cause: "reading", goalId });
    expect(after).toMatchObject({ causeSource: "user", analysis: "看错了题" });
    expect(await listMistakes(userId, { cause: "method" })).toHaveLength(0);
    expect(await listMistakes(userId, { status: "mastered" })).toHaveLength(0);
    expect(await listMistakes(userId, { kpId: kp.id, status: "open" })).toHaveLength(1);
  });

  it("分析失败时错题仍在，稍后可以重试", async () => {
    setMock("error_diagnose", () => {
      throw Object.assign(new Error("x"), { statusCode: 401 });
    });
    const { load } = await setup(["fill"], [false]);
    expect(await load()).toMatchObject([{ cause: null, status: "open" }]);
  });
});

describe("错题强化", () => {
  const train = async (userId: string, id: string, outcomes: boolean[]) => {
    const s = await startTraining(userId, [id]);
    await queue.drain();
    const list = await answerAll(userId, s.id, outcomes);
    await queue.drain();
    return list;
  };

  it("同类 → 变式 → 迁移 → 攻克；衍生题围绕原题且不重复", async () => {
    const inputs: GenerateInput[] = [];
    setMock("question_generate", (i) => {
      inputs.push(i as GenerateInput);
      return questionGenerate.mock(i as GenerateInput);
    });
    const { userId, load, list } = await setup(["single"], [false]);
    const [m] = await load();
    const seen = [list[0].stem];
    for (const [level, n] of [
      ["similar", 2],
      ["variant", 1],
      ["transfer", 1],
    ] as const) {
      const done = await train(userId, m.id, [true]);
      expect(done).toHaveLength(n);
      expect(done.every((q) => q.variantOf === list[0].id && q.variantLevel === level)).toBe(true);
      expect(done.every((q) => q.verifyStatus === "verified")).toBe(true);
      seen.push(...done.map((q) => q.stem));
    }
    expect(new Set(seen).size).toBe(seen.length);
    const [after] = await load();
    expect(after).toMatchObject({ status: "mastered", stage: "done" });
    expect(after.events).toHaveLength(4);
    // 出题时带上了原题、错误作答和错因
    const variant = inputs.find((i) => i.variant?.level === "similar")!.variant!;
    expect(variant.stem).toContain(list[0].stem);
    expect(variant.wrongAnswer).not.toBe("");
    expect(variant.analysis).toBe(m.analysis);
    await expect(startTraining(userId, [m.id])).rejects.toThrow("已经攻克");
  });

  it("连错两道要先重学；每天最多 5 道；衍生题做错不另记错题", async () => {
    const { userId, load } = await setup(["judge"], [false]);
    const [m] = await load();
    await train(userId, m.id, [false]);
    expect(await load()).toMatchObject([{ stage: "relearn", status: "training" }]);
    await expect(startTraining(userId, [m.id])).rejects.toThrow("回看讲解");
    await markRelearned(userId, m.id);
    await train(userId, m.id, [true, false]);
    // 今天做了 4 道，只剩 1 道
    const last = await train(userId, m.id, [true]);
    expect(last).toHaveLength(1);
    await expect(startTraining(userId, [m.id])).rejects.toThrow("明天再来");
    expect(await load()).toHaveLength(1);
  });

  it("强化题改分后，进度按新结果重放", async () => {
    const { userId, load } = await setup(["judge"], [false]);
    const [m] = await load();
    const [a, b] = await train(userId, m.id, [true, false]);
    expect(await load()).toMatchObject([{ stage: "similar" }]);
    const [wrong] = await getDb().select().from(attempts).where(eq(attempts.questionId, b.id));
    await overrideScore(userId, wrong.id, wrong.maxScore);
    expect(await load()).toMatchObject([{ stage: "variant" }]);
    await forceVoid(userId, a.id);
    const [after] = await load();
    expect(after.stage).toBe("similar");
    expect(after.events).toHaveLength(1);
  });

  it("普通练习不会选到衍生题", async () => {
    const { userId, goalId, kp, load } = await setup(["single"], [false]);
    const [m] = await load();
    await startTraining(userId, [m.id]);
    await queue.drain();
    const { id } = await startPractice(userId, {
      goalId,
      kpIds: [kp.id],
      count: 3,
      difficulty: 3,
      types: ["single"],
    });
    await queue.drain();
    expect((await loadQuestions(id, userId)).every((q) => q.variantOf === null)).toBe(true);
  });
});

it("同时提交多题，掌握度不会互相覆盖", async () => {
  const { userId, goalId, kp, sessionId } = await setup(["single", "judge", "fill", "single"], []);
  const list = await loadQuestions(sessionId, userId);
  await Promise.all(
    list.map((q) =>
      submitAnswer(userId, sessionId, {
        questionId: q.id,
        answer: answerFor(q, true),
        durationMs: 1000,
      }),
    ),
  );
  expect((await loadMastery(goalId)).get(kp.id)).toMatchObject({ attemptCount: 4 });
  const links = await getDb().select().from(questionKps).where(eq(questionKps.kpId, kp.id));
  expect(links).toHaveLength(4);
  expect(await getDb().select().from(mistakes).where(eq(mistakes.userId, userId))).toHaveLength(0);
  expect(await getDb().select().from(questions).where(eq(questions.userId, userId))).toHaveLength(
    4,
  );
});
