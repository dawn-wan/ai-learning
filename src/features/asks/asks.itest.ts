import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/db";
import { answerPhotos, asks, practiceSessions, tutorThreads } from "@/db/schema";
import { getJob } from "@/features/jobs/service";
import { addPhoto, getPhoto } from "@/features/photos/service";
import { ask, getTutor } from "@/features/tutor/service";
import { clearMocks, setMock } from "@/llm/adapters/mock";
import type { TutorInput } from "@/llm/tasks/tutor";
import { createTestGoal } from "@/test-goal";
import { createTestUser } from "@/test-utils";
import { createTestQueue } from "@/worker/test-queue";
import { createAsk, deleteAsk, getAsk, listAsks } from "./service";

const readImage = vi.hoisted(() => vi.fn());
vi.mock("@/ocr/engine", () => ({ readImage }));
vi.mock("@/ocr/models", () => ({ ocrReady: () => true }));

const queue = createTestQueue();
let g: Awaited<ReturnType<typeof createTestGoal>>;
beforeAll(async () => void (g = await createTestGoal(queue)));
afterEach(clearMocks);
afterAll(closeDb);

const solve = async (text: string) => {
  const { id } = await createAsk(g.userId, { text });
  await queue.drain();
  return getAsk(g.userId, id);
};
async function read(stream: AsyncGenerator<string>) {
  let text = "";
  for await (const p of stream) text += p;
  return text;
}
const solution = (finalAnswer: string) => () => ({
  reasoning: "",
  answerable: true,
  problem: "",
  choices: [],
  judge: false,
  blanks: [],
  finalAnswer,
});

describe("解答录入的题目", () => {
  it("分步解答，并独立再解一次核对答案", async () => {
    const r = await solve("解方程 $2x+3=11$");
    expect(r.explanation).toMatchObject({ reject: false, answer: "$x=4$" });
    expect(r.explanation!.steps).toHaveLength(2);
    expect(r.check).toEqual({ result: "agree", other: "x=4" });
    expect((await listAsks(g.userId))[0].id).toBe(r.id);
  });

  it("两次结果不一致时提醒；复核失败时照常给出解答", async () => {
    setMock("question_solve", solution("x=5"));
    expect((await solve("解方程 $2x+3=11$")).check).toEqual({ result: "differ", other: "x=5" });
    setMock("question_solve", () => {
      throw new Error("服务不可用");
    });
    const r = await solve("解方程 $2x+3=11$");
    expect(r.explanation!.answer).toBe("$x=4$");
    expect(r.check!.result).toBe("none");
  }, 20_000);

  it("没有唯一答案的问题不比对两次结果", async () => {
    setMock("question_explain", () => ({
      reject: false,
      concern: "none",
      problem: "",
      points: ["单调性"],
      approach: "从图象的升降理解",
      steps: [{ title: "定义", content: "……" }],
      open: true,
      answer: "随自变量增大而增大或减小的性质",
      feedback: "",
      pitfalls: [],
    }));
    setMock("question_solve", solution("另一种说法"));
    expect((await solve("什么是单调性？")).check!.result).toBe("none");
  });

  it("不是学习问题时不解答，也不能追问", async () => {
    const r = await solve("今天天气怎么样？");
    expect(r.explanation).toMatchObject({ reject: true, steps: [], answer: "" });
    const context = { askId: r.id };
    await expect(getTutor(g.userId, context)).rejects.toThrow("只解答学习问题");
    await expect(ask(g.userId, { context, text: "？" })).rejects.toThrow("只解答学习问题");
  });

  it("失败后保留题目，可以重试", async () => {
    setMock("question_explain", () => {
      throw new Error("服务不可用");
    });
    const r = await solve("解方程 $2x+3=11$");
    expect(r.explanation).toBeNull();
    expect((await getJob(g.userId, r.jobId!)).status).toBe("failed");
  }, 20_000);
});

describe("追问", () => {
  it("带上题目、解答和正在问的那一步，历史会保留；删除题目时一起删除", async () => {
    const r = await solve("解方程 $2x+3=11$，我算出来是 7");
    const context = { askId: r.id };
    await expect(getTutor(g.userId, context)).resolves.toMatchObject({ messages: [], drill: null });
    let input: TutorInput | undefined;
    let rules = "";
    setMock("tutor_chat", (i, req) => {
      input = i as TutorInput;
      rules = req.instructions;
      return "因为两边要同时减去 3。";
    });
    await read(await ask(g.userId, { context, text: "为什么要变号？", blockId: "0" }));
    expect(input!.focus).toContain("第 1 步 移项");
    expect(input!.question).toMatchObject({ open: false, answer: "$x=4$" });
    expect(input!.question!.stem).toContain("我算出来是 7");
    expect(rules).toContain("你只负责答疑");
    expect((await getTutor(g.userId, context)).messages.map((m) => m.content)).toEqual([
      "为什么要变号？",
      "因为两边要同时减去 3。",
    ]);
    await deleteAsk(g.userId, r.id);
    const threads = await getDb().select().from(tutorThreads).where(eq(tutorThreads.askId, r.id));
    expect(threads).toEqual([]);
  });

  it("别人的题看不到、问不了、删不掉", async () => {
    const r = await solve("解方程 $2x+3=11$");
    const other = await createTestUser();
    const context = { askId: r.id };
    await expect(getAsk(other, r.id)).rejects.toThrow("不存在");
    await expect(getTutor(other, context)).rejects.toThrow("不存在");
    await expect(ask(other, { context, text: "？" })).rejects.toThrow("不存在");
    await expect(deleteAsk(other, r.id)).rejects.toThrow("不存在");
    expect(await listAsks(other)).toEqual([]);
  });
});

describe("拍题和模考", () => {
  const photo = () => {
    const b = Buffer.alloc(40);
    b.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0]);
    return new File([b], "a.jpg");
  };

  it("题目照片按题目整理，图片随即删除", async () => {
    readImage.mockResolvedValue("解方程 2x+3=11");
    const { id } = await addPhoto(g.userId, null, photo());
    await queue.drain();
    expect(await getPhoto(g.userId, id)).toMatchObject({ text: "解方程 2x+3=11" });
    const [row] = await getDb().select().from(answerPhotos).where(eq(answerPhotos.id, id));
    expect(row).toMatchObject({ file: null, questionId: null });
  });

  it("模考进行中不能问题目，也不能拍题", async () => {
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
    const before = await getDb().select().from(asks).where(eq(asks.userId, g.userId));
    await expect(createAsk(g.userId, { text: "解方程" })).rejects.toThrow("模考进行中");
    await expect(addPhoto(g.userId, null, photo())).rejects.toThrow("模考进行中");
    const after = await getDb().select().from(asks).where(eq(asks.userId, g.userId));
    expect(after).toHaveLength(before.length);
    await getDb().delete(practiceSessions).where(eq(practiceSessions.id, exam.id));
  });
});
