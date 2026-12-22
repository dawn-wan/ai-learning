import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db";
import { llmCalls, questionBatches, questionKps, questions } from "@/db/schema";
import { getJob } from "@/features/jobs/service";
import { clearMocks, setMock } from "@/llm/adapters/mock";
import { gatewayConfig } from "@/llm/gateway";
import {
  questionGenerate,
  questionSolve,
  type GenerateInput,
  type QuestionDraft,
} from "@/llm/tasks/question";
import { createTestGoal } from "@/test-goal";
import { createTestQueue } from "@/worker/test-queue";
import { generateQuestions, isDuplicate } from "./pipeline";
import { questionStats, requestQuestions } from "./service";
import { QUESTION_TYPE_KEYS } from "./types";

const queue = createTestQueue();
beforeAll(() => void (gatewayConfig.backoffMs = 0));
afterEach(clearMocks);
afterAll(closeDb);

const demo = (i: unknown) =>
  questionGenerate.mock(i as GenerateInput) as { questions: QuestionDraft[] };
const lastBatch = async (kpId: string) => {
  const rows = await getDb().select().from(questionBatches).where(eq(questionBatches.kpId, kpId));
  return rows.at(-1)!;
};

describe("出题流水线", () => {
  it("5 个知识点各出 10 题，全部通过校验且不重复", async () => {
    const { userId, goal, points, syllabusId } = await createTestGoal(queue);
    const types = ["single", "multiple", "judge", "fill", "solve"] as const;
    const all = await Promise.all(
      types.map((type, i) =>
        generateQuestions(userId, goal.spec, {
          kpId: points[i].id,
          type,
          difficulty: 3,
          count: 10,
        }),
      ),
    );
    expect(all.map((ids) => ids.length)).toEqual([10, 10, 10, 10, 10]);
    const rows = await getDb().select().from(questions).where(eq(questions.syllabusId, syllabusId));
    expect(new Set(rows.map((r) => r.stem + r.options.map((o) => o.text).sort())).size).toBe(50);
    expect(rows.every((r) => r.verifyStatus === "verified")).toBe(true);
    expect(await questionStats(syllabusId)).toMatchObject({ generated: 50, verified: 50 });
  });

  it("答案错误的题被拦下，并记录原因", async () => {
    const { userId, goal, points } = await createTestGoal(queue);
    setMock("question_generate", (i) => {
      const r = demo(i);
      // 第一批的前两题故意写错答案
      if ((i as GenerateInput).existingCount === 0) {
        r.questions[0].blanks = [["999"]];
        r.questions[1].blanks = [["-7"]];
      }
      return r;
    });
    const req = { kpId: points[0].id, type: "fill" as const, difficulty: 2, count: 5 };
    const ids = await generateQuestions(userId, goal.spec, req);
    expect(ids).toHaveLength(5);
    const batch = await lastBatch(points[0].id);
    expect(batch).toMatchObject({ generated: 7, rejectedAnswer: 2, verified: 5 });
    expect(batch.rejects[0].reason).toContain("不一致");
    const saved = await getDb().select().from(questions).where(eq(questions.userId, userId));
    expect(JSON.stringify(saved.map((q) => q.answer))).not.toMatch(/999|-7/);
  });

  it("第一次解错、第二次一致的标为待核对；解题者看不到答案", async () => {
    const { userId, goal, points } = await createTestGoal(queue);
    let calls = 0;
    setMock("question_solve", (i, req) => {
      expect(JSON.stringify(req.messages)).not.toContain("移项时没有变号");
      const r = questionSolve.mock(i as never) as { choices: string[] };
      return calls++ === 0 ? { ...r, choices: ["Z"] } : r;
    });
    await generateQuestions(userId, goal.spec, {
      kpId: points[0].id,
      type: "single",
      difficulty: 3,
      count: 1,
    });
    expect(calls).toBe(2);
    expect(await lastBatch(points[0].id)).toMatchObject({ doubtful: 1, verified: 0 });
  });

  it("重复题和格式错误的题被淘汰；一直不合格时到上限就停", async () => {
    const { userId, goal, points } = await createTestGoal(queue);
    setMock("question_generate", (i) =>
      demo({ ...(i as GenerateInput), existingCount: 0, count: 2 }),
    );
    const req = { kpId: points[0].id, type: "judge" as const, difficulty: 3, count: 4 };
    expect(await generateQuestions(userId, goal.spec, req)).toHaveLength(2);
    expect(await lastBatch(points[0].id)).toMatchObject({ generated: 12, rejectedDuplicate: 10 });

    setMock("question_generate", (i) => {
      const r = demo(i);
      return { questions: r.questions.map((q) => ({ ...q, steps: [] })) };
    });
    const { jobId } = await requestQuestions(userId, goal.id, {
      kpId: points[1].id,
      type: "single",
      difficulty: 3,
      count: 2,
    });
    await queue.drain();
    expect(await getJob(userId, jobId)).toMatchObject({ status: "failed" });
    expect(await lastBatch(points[1].id)).toMatchObject({ generated: 6, rejectedFormat: 6 });
  });

  it("用到的其他知识点记为辅助，编造的编号忽略", async () => {
    const { userId, goal, points } = await createTestGoal(queue);
    setMock("question_generate", (i) => {
      const r = demo(i);
      r.questions[0].relatedCodes = ["K1", "K1", "K99"];
      return r;
    });
    const [id] = await generateQuestions(userId, goal.spec, {
      kpId: points[0].id,
      type: "single",
      difficulty: 3,
      count: 1,
    });
    const kps = await getDb().select().from(questionKps).where(eq(questionKps.questionId, id));
    expect(kps).toHaveLength(2);
    expect(kps.find((k) => !k.isPrimary)?.kpId).toBe(points[1].id);
  });

  it("每种题型都能生成；代码能比对的答案不额外调用模型", async () => {
    const { userId, goal, points } = await createTestGoal(queue);
    for (const type of QUESTION_TYPE_KEYS) {
      const ids = await generateQuestions(userId, goal.spec, {
        kpId: points[0].id,
        type,
        difficulty: 3,
        count: 1,
      });
      expect(ids).toHaveLength(1);
    }
    const calls = await getDb().select().from(llmCalls).where(eq(llmCalls.userId, userId));
    expect(calls.filter((c) => c.task === "answer_equivalence")).toHaveLength(0);
    // 写作题不需要解题校验
    expect(calls.filter((c) => c.task === "question_solve")).toHaveLength(5);
  });
});

it("重复判断：换了数字不算重复，意思相同且数字相同才算", () => {
  const q = (content: string, embedding: number[] | null = null) => ({
    content,
    embedding,
    embeddingModelId: "m",
  });
  expect(isDuplicate(q("解方程 $2x+3=11$"), q("解方程 $2x+3=13$"))).toBe(false);
  expect(isDuplicate(q("解方程 $2x+3=11$。"), q("解方程 $2x + 3 = 11$"))).toBe(true);
  expect(isDuplicate(q("说明光合作用的过程", [1, 0]), q("植物如何制造养分", [0.99, 0.05]))).toBe(
    true,
  );
  expect(isDuplicate(q("说明光合作用的过程", [1, 0]), q("植物如何呼吸", [0.5, 0.8]))).toBe(false);
});
