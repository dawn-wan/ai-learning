import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { closeDb, getDb } from "@/db";
import { answerPhotos, questions } from "@/db/schema";
import { getJob } from "@/features/jobs/service";
import { clearMocks, setMock } from "@/llm/adapters/mock";
import { createTestGoal } from "@/test-goal";
import { createTestUser } from "@/test-utils";
import { createTestQueue } from "@/worker/test-queue";
import { addPhoto, getPhoto } from "./service";

const readImage = vi.hoisted(() => vi.fn());
vi.mock("@/ocr/engine", () => ({ readImage }));
vi.mock("@/ocr/models", () => ({ ocrReady: () => true }));

const queue = createTestQueue();
let g: Awaited<ReturnType<typeof createTestGoal>>;
let solve: string;
let single: string;
beforeAll(async () => {
  g = await createTestGoal(queue);
  const base = {
    userId: g.userId,
    syllabusId: g.syllabusId,
    stem: "解方程 $2x+3=11$。",
    answer: { kind: "text" as const, final: "保密的参考答案" },
    steps: ["保密的参考答案"],
    hints: [],
    maxScore: 12,
    difficulty: 2,
    estSeconds: 60,
    verifyStatus: "verified" as const,
    promptVersion: 1,
  };
  const rows = await getDb()
    .insert(questions)
    .values([
      { ...base, type: "solve" },
      { ...base, type: "single" },
    ])
    .returning({ id: questions.id });
  [solve, single] = rows.map((r) => r.id);
});
afterEach(() => {
  clearMocks();
  readImage.mockReset();
});
afterAll(closeDb);

const photo = () => {
  const b = Buffer.alloc(40);
  b.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0]);
  return new File([b], "a.jpg");
};
const row = async (id: string) =>
  (await getDb().select().from(answerPhotos).where(eq(answerPhotos.id, id)))[0];

describe("拍照作答", () => {
  it("识别后由模型整理，图片随即删除；模型看不到答案", async () => {
    readImage.mockResolvedValue("解：2x=8\nx=4");
    let prompt = "";
    setMock("photo_tidy", (_, req) => {
      prompt = req.messages[0].content;
      return { text: "解：$2x=8$\n$x=4$", doubts: ["第 1 行的 8 也可能是 3"] };
    });
    const { id } = await addPhoto(g.userId, solve, photo());
    expect((await row(id)).file).not.toBeNull();
    await queue.drain();
    expect(await getPhoto(g.userId, id)).toEqual({
      id,
      text: "解：$2x=8$\n$x=4$",
      doubts: ["第 1 行的 8 也可能是 3"],
    });
    expect((await row(id)).file).toBeNull();
    expect(prompt).toContain("2x=8");
    expect(prompt).not.toContain("保密的参考答案");
    // 再拍一张时，用过的记录被清掉
    readImage.mockResolvedValue("第二张");
    await addPhoto(g.userId, solve, photo());
    expect(await row(id)).toBeUndefined();
    await queue.drain();
  });

  it("模型不可用时仍然给出识别的原文，并提醒核对", async () => {
    readImage.mockResolvedValue("x=4");
    setMock("photo_tidy", () => {
      throw new Error("服务不可用");
    });
    const { id } = await addPhoto(g.userId, solve, photo());
    await queue.drain();
    const r = await getPhoto(g.userId, id);
    expect(r.text).toBe("x=4");
    expect(r.doubts[0]).toContain("没能自动整理");
  });

  it("没有文字时提示重拍", async () => {
    readImage.mockResolvedValue("");
    const { jobId } = await addPhoto(g.userId, solve, photo());
    await queue.drain();
    expect(await getJob(g.userId, jobId)).toMatchObject({
      status: "failed",
      error: expect.stringContaining("没有识别到文字"),
    });
  });

  it("别人的题目和照片不能用；选择题不接受照片", async () => {
    const other = await createTestUser();
    await expect(addPhoto(other, solve, photo())).rejects.toThrow("不存在");
    await expect(addPhoto(g.userId, single, photo())).rejects.toThrow("不需要拍照");
    readImage.mockResolvedValue("x");
    const { id } = await addPhoto(g.userId, solve, photo());
    await expect(getPhoto(other, id)).rejects.toThrow("不存在");
    await queue.drain();
  });
});
