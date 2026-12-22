import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db";
import { attempts, lessons, mistakes, practiceSessions, tutorMessages } from "@/db/schema";
import { loadStats } from "@/features/analysis/stats";
import { openLesson } from "@/features/lessons/service";
import { overrideScore } from "@/features/practice/grading";
import { getSession, startPractice, submitAnswer } from "@/features/practice/service";
import { createTestGoal } from "@/test-goal";
import { answerFor, loadQuestions } from "@/test-practice";
import { createTestUser } from "@/test-utils";
import { createTestQueue } from "@/worker/test-queue";
import { clearMocks, setMock } from "@/llm/adapters/mock";
import type { TutorInput } from "@/llm/tasks/tutor";
import { addMistake, ask, getTutor } from "./service";

const queue = createTestQueue();
let g: Awaited<ReturnType<typeof createTestGoal>>;
beforeAll(async () => {
  g = await createTestGoal(queue);
});
afterEach(clearMocks);
afterAll(closeDb);

async function read(stream: AsyncGenerator<string>) {
  let text = "";
  for await (const p of stream) text += p;
  return text;
}

/** 一次两道单选题的练习 */
async function setup() {
  const { id } = await startPractice(g.userId, {
    goalId: g.goalId,
    kpIds: [g.points[0].id],
    count: 2,
    difficulty: 2,
    types: ["single"],
  });
  await queue.drain();
  const [q] = await loadQuestions(id, g.userId);
  return { id, q, context: { sessionId: id, questionId: q.id } };
}

/** 记下传给模型的内容 */
function spy() {
  const seen: { input: TutorInput; instructions: string; messages: { content: string }[] }[] = [];
  setMock("tutor_chat", (input, req) => {
    seen.push({
      input: input as TutorInput,
      instructions: req.instructions,
      messages: req.messages,
    });
    return "先想想第一步要做什么？";
  });
  return seen;
}

const hintOf = async (id: string, qid: string) =>
  (await getSession(g.userId, id)).questions.find((x) => x.id === qid)!.hintLevel;

describe("没提交的题", () => {
  it("带上草稿，只引导；计入提示，最多 2 级", async () => {
    const { id, q, context } = await setup();
    const seen = spy();
    const draft = answerFor(q, false);
    expect((await getTutor(g.userId, context)).open).toBe(true);
    expect(await hintOf(id, q.id)).toBe(0);
    await read(await ask(g.userId, { context, text: "从哪里入手？", draft }));
    expect(await hintOf(id, q.id)).toBe(1);
    await read(await ask(g.userId, { context, text: "然后呢？" }));
    await read(await ask(g.userId, { context, text: "再然后呢？" }));
    expect(await hintOf(id, q.id)).toBe(2);

    expect(seen[0].instructions).toContain("不能说出答案");
    expect(seen[0].instructions).toContain(q.stem.slice(0, 10));
    const key = draft.kind === "choice" ? draft.keys[0] : "";
    expect(seen[0].input.question!.studentAnswer).toContain(`${key}. `);
    // 第三次提问带着前两轮对话
    expect(seen[2].messages.map((m) => m.content)).toEqual([
      "从哪里入手？",
      "先想想第一步要做什么？",
      "然后呢？",
      "先想想第一步要做什么？",
      "再然后呢？",
    ]);
    const state = await getTutor(g.userId, context);
    expect(state.messages).toHaveLength(6);
    expect(state.drill).toBeNull();

    // 提示次数进入作答记录
    await submitAnswer(g.userId, id, {
      questionId: q.id,
      answer: answerFor(q, true),
      durationMs: 1000,
    });
    const [a] = await getDb().select().from(attempts).where(eq(attempts.sessionId, id));
    expect(a.hintLevel).toBe(2);
  });

  it("模型出错时不计提示，也不留下消息", async () => {
    const { id, q, context } = await setup();
    setMock("tutor_chat", () => {
      throw new Error("bad");
    });
    await expect(ask(g.userId, { context, text: "？" })).rejects.toThrow();
    expect(await hintOf(id, q.id)).toBe(0);
    expect((await getTutor(g.userId, context)).messages).toEqual([]);
  }, 20_000);

  it("中途停止时保存已经收到的部分", async () => {
    const { context } = await setup();
    setMock("tutor_chat", () => "很长的回答".repeat(20));
    const stream = await ask(g.userId, { context, text: "讲讲" });
    await stream.next();
    await stream.return();
    const { messages } = await getTutor(g.userId, context);
    expect(messages[1].content).toContain("回答没有完成");
  });
});

describe("提交之后", () => {
  it("能看到作答和错因，可以完整讲解；做对的题也能加入错题本", async () => {
    const { id, q, context } = await setup();
    await expect(addMistake(g.userId, context)).rejects.toThrow("还没有批改结果");
    await submitAnswer(g.userId, id, {
      questionId: q.id,
      answer: answerFor(q, true),
      durationMs: 1000,
    });
    const seen = spy();
    await read(await ask(g.userId, { context, text: "完整讲一遍" }));
    expect(seen[0].instructions).not.toContain("不能说出答案");
    expect(seen[0].input.question!.grading[0]).toContain("得分 5 / 5");

    const state = await getTutor(g.userId, context);
    expect(state).toMatchObject({ open: false, canAddMistake: true });
    expect(state.drill).toMatchObject({ kpIds: [g.points[0].id], types: ["single"] });
    await addMistake(g.userId, context);
    await addMistake(g.userId, context);
    expect((await getTutor(g.userId, context)).canAddMistake).toBe(false);
    const own = () => getDb().select().from(mistakes).where(eq(mistakes.questionId, q.id));
    expect(await own()).toMatchObject([{ manual: true, status: "open", cause: null }]);

    const stats = await loadStats(g.userId, g.goalId, 7);
    expect(stats.causes).toEqual([]);
    expect(stats.openMistakes).toBe(1);

    // 手动加入的题，改分后仍然留在错题本
    const [a] = await getDb().select().from(attempts).where(eq(attempts.sessionId, id));
    await overrideScore(g.userId, a.id, 5);
    expect(await own()).toHaveLength(1);
  });
});

describe("课程", () => {
  it("带上课程内容和正在问的那一段", async () => {
    const [lesson] = await getDb()
      .select()
      .from(lessons)
      .where(eq(lessons.goalId, g.goalId))
      .orderBy(lessons.sort)
      .limit(1);
    await openLesson(g.userId, lesson.id);
    await queue.drain();
    const [ready] = await getDb().select().from(lessons).where(eq(lessons.id, lesson.id));
    const block = ready.blocks.find((b) => b.type === "example")!;
    const seen = spy();
    const context = { lessonId: lesson.id };
    await read(await ask(g.userId, { context, text: "没看懂", blockId: block.id }));
    expect(seen[0].input.focus).toContain(block.steps[0]);
    expect(seen[0].instructions).toContain("移项忘记变号");
    expect((await getTutor(g.userId, context)).messages).toHaveLength(2);
  });
});

describe("限制", () => {
  it("模考进行中，任何地方都不能答疑", async () => {
    const { context } = await setup();
    const [exam] = await getDb()
      .insert(practiceSessions)
      .values({
        userId: g.userId,
        goalId: g.goalId,
        mode: "exam",
        title: "模考",
        items: [],
        status: "active",
        startedAt: new Date(),
        deadlineAt: new Date(Date.now() + 60_000),
      })
      .returning();
    await expect(getTutor(g.userId, context)).rejects.toThrow("交卷后");
    await expect(ask(g.userId, { context, text: "？" })).rejects.toThrow("交卷后");
    await getDb().delete(practiceSessions).where(eq(practiceSessions.id, exam.id));
    await getTutor(g.userId, context);
  });

  it("摸底测试中不能用；别的用户看不到", async () => {
    const { id, context } = await setup();
    await expect(getTutor(await createTestUser(), context)).rejects.toThrow("不存在");
    await getDb()
      .update(practiceSessions)
      .set({ mode: "placement" })
      .where(eq(practiceSessions.id, id));
    await expect(ask(g.userId, { context, text: "？" })).rejects.toThrow("测试中不能使用");
    const [{ n }] = await getDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(tutorMessages);
    expect(n).toBeGreaterThan(0);
  });
});
