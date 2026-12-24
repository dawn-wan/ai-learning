import { and, eq, gte } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { topoOrder } from "@/core/graph";
import { closeDb, getDb } from "@/db";
import { generationJobs, llmCalls } from "@/db/schema";
import { enqueueJob, getJob, retryJob } from "@/features/jobs/service";
import { enableDemo, setBudgets } from "@/features/llm-settings/service";
import {
  getLesson,
  listLessons,
  openLesson,
  requestRewrite,
  restoreBlock,
  setLessonCompleted,
} from "@/features/lessons/service";
import {
  createPoint,
  deleteImpact,
  deletePoint,
  loadSyllabus,
  movePoint,
  updatePoint,
} from "@/features/syllabus/service";
import { AppError } from "@/lib/errors";
import { clearMocks, setMock } from "@/llm/adapters/mock";
import { gatewayConfig } from "@/llm/gateway";
import { createDemoGoal, demoSpec } from "@/test-goal";
import { createTestUser } from "@/test-utils";
import { createTestQueue } from "@/worker/test-queue";
import { clarifyGoal, deleteGoal, draftGoal, getGoal, listGoals } from "./service";
import { goalSpecSchema, type GoalSpec } from "./spec";

const queue = createTestQueue();
beforeAll(() => void (gatewayConfig.backoffMs = 0));
afterEach(clearMocks);
afterAll(closeDb);

async function demoUser() {
  const userId = await createTestUser();
  await enableDemo(userId);
  return userId;
}

async function builtGoal() {
  const userId = await demoUser();
  const { id, jobId } = await createDemoGoal(userId, demoSpec);
  await queue.drain();
  expect((await getJob(userId, jobId)).error).toBeNull();
  const goal = await getGoal(userId, id);
  return { userId, goal, syllabusId: goal.syllabusId };
}

describe("目标录入", () => {
  it.each([
    ["高考数学考到 120 分", "exam"],
    ["三个月学会 React", "skill"],
    ["了解中国近代史", "knowledge"],
  ])("识别类型：%s", async (text, type) => {
    const userId = await demoUser();
    const r = await clarifyGoal(userId, text);
    expect(r.type).toBe(type);
    expect(r.questions.some((q) => q.field === "examVariant")).toBe(text.includes("高考"));
    expect(r.questions.length).toBeLessThanOrEqual(5);
    const draft = await draftGoal(userId, {
      text,
      answers: [{ field: "currentLevel", question: "", answer: "零基础" }],
    });
    expect(draft.type).toBe(type);
    // 用户没说考试日期，不能替他编一个，也就不能直接提交
    expect(draft.examDate).toBeNull();
    expect(goalSpecSchema.safeParse(draft).success).toBe(type !== "exam");
  });

  it("模型忘记问卷别时，代码仍会问", async () => {
    const userId = await demoUser();
    setMock("goal_clarify", () => ({
      type: "exam",
      subject: "英语",
      examName: "普通高等学校招生全国统一考试",
      questions: Array(5).fill({ field: "other", question: "?", options: [] }),
    }));
    const { questions } = await clarifyGoal(userId, "高考英语");
    expect(questions[0].field).toBe("examVariant");
    expect(questions).toHaveLength(5);
  });

  it("关键字段缺失时不能提交", () => {
    const errorsOf = (patch: Partial<GoalSpec>) =>
      goalSpecSchema.safeParse({ ...demoSpec, ...patch }).error?.issues.map((i) => i.path[0]);
    expect(errorsOf({})).toBeUndefined();
    expect(errorsOf({ examVariant: null })).toEqual(["examVariant"]);
    expect(errorsOf({ examDate: null, targetScore: null })).toEqual(["examDate", "targetScore"]);
    expect(errorsOf({ targetScore: 200 })).toEqual(["targetScore"]);
    expect(errorsOf({ currentLevel: "", studyDays: [] })).toEqual(["currentLevel", "studyDays"]);
  });
});

describe("图谱生成", () => {
  it("生成模块、知识点、前置关系、权重和课程目录", async () => {
    const { userId, goal, syllabusId } = await builtGoal();
    expect(goal.status).toBe("active");
    const { points, edges } = await loadSyllabus(syllabusId);
    expect(points).toHaveLength(9);
    expect(points.reduce((s, p) => s + p.weight, 0)).toBeCloseTo(100);
    expect(points.every((p) => p.weight > 0 && p.description && p.source === "ai_unverified")).toBe(
      true,
    );
    expect(edges).toHaveLength(6);
    expect((await listGoals(userId))[0].lessonsTotal).toBeGreaterThan(0);
  });

  it("大型科目：100 个知识点，模型给出带环的关系也能处理", async () => {
    setMock("syllabus_modules", () => ({
      modules: Array.from({ length: 10 }, (_, i) => ({
        name: `模块${i}`,
        description: "",
        weight: 10,
        pointCount: 10,
      })),
    }));
    setMock("syllabus_points", (i) => ({
      points: Array.from({ length: 10 }, (_, n) => ({
        name: `${(i as { module: { name: string } }).module.name}-${n}`,
        description: "x",
        requirement: "",
        importance: 3,
        estMinutes: 20,
      })),
    }));
    setMock("syllabus_edges", (i) => {
      const codes = (i as { points: { code: string }[] }).points.map((p) => p.code);
      return {
        edges: [
          ...codes.map((c, n) => ({
            from: c,
            to: codes[(n + 1) % codes.length],
            confidence: n === 40 ? 0.1 : 0.9,
          })),
          { from: "K999", to: "K1", confidence: 1 },
        ],
      };
    });
    const { syllabusId } = await builtGoal();
    const { points, edges } = await loadSyllabus(syllabusId);
    expect(points).toHaveLength(100);
    expect(edges).toHaveLength(99);
    const order = topoOrder(
      points.map((p) => p.id),
      edges,
    );
    // 最弱的一条是第 41 → 42，断开后从第 42 个开始
    expect(order[0]).toBe(points[41].id);
  });

  it("中途失败后重试，只补没完成的模块", async () => {
    const userId = await demoUser();
    let broken = true;
    const asked: string[] = [];
    setMock("syllabus_points", (i) => {
      const { name } = (i as { module: { name: string } }).module;
      asked.push(name);
      if (name === "函数" && broken) throw Object.assign(new Error("x"), { statusCode: 401 });
      return {
        points: [
          { name: `${name}点`, description: "", requirement: "", importance: 3, estMinutes: 20 },
        ],
      };
    });
    const { id, jobId } = await createDemoGoal(userId, demoSpec);
    await queue.drain();
    expect((await getJob(userId, jobId)).status).toBe("failed");
    expect((await getGoal(userId, id)).status).toBe("building");
    broken = false;
    asked.length = 0;
    await retryJob(userId, jobId);
    await queue.drain();
    expect((await getJob(userId, jobId)).status).toBe("succeeded");
    // 其他模块的结果已保留，只补失败的那个，也不会重复写入
    expect(asked).toEqual(["函数"]);
    const { modules } = await loadSyllabus((await getGoal(userId, id)).syllabusId);
    expect(modules.map((m) => m.points.length)).toEqual([1, 1, 1]);
  });
});

describe("图谱编辑", () => {
  it("新增、修改、移动、删除后，权重和课程目录同步更新", async () => {
    const { userId, goal, syllabusId } = await builtGoal();
    let s = await loadSyllabus(syllabusId);
    const lessonsBefore = await listLessons(goal.id);
    // 目标页按模块列出课程
    expect(new Set(lessonsBefore.map((l) => l.moduleId))).toEqual(
      new Set(s.modules.map((m) => m.id)),
    );
    const base = { description: "", requirement: "", importance: 3, estMinutes: 40 };

    const added = await createPoint(userId, syllabusId, {
      ...base,
      name: "绝对值方程",
      parentId: s.modules[0].id,
    });
    s = await loadSyllabus(syllabusId);
    expect(s.points.reduce((t, p) => t + p.weight, 0)).toBeCloseTo(100);
    expect(s.points.find((p) => p.id === added.id)?.source).toBe("user_confirmed");
    expect(await listLessons(goal.id)).toHaveLength(lessonsBefore.length + 1);

    const before = s.points.find((p) => p.id === added.id)!.weight;
    await updatePoint(userId, added.id, { ...base, name: "含绝对值的方程", importance: 5 });
    await movePoint(userId, added.id, "up");
    s = await loadSyllabus(syllabusId);
    expect(s.points.find((p) => p.id === added.id)!.weight).toBeGreaterThan(before);
    expect(s.modules[0].points.map((p) => p.name)[2]).toBe("含绝对值的方程");

    await deletePoint(userId, added.id);
    expect(await listLessons(goal.id)).toHaveLength(lessonsBefore.length);
  });

  it("删除前说明影响；删除模块会带走知识点和课程", async () => {
    const { userId, goal, syllabusId } = await builtGoal();
    const s = await loadSyllabus(syllabusId);
    expect(await deleteImpact(userId, s.modules[0].id)).toMatchObject({ points: 3, dependents: 2 });
    const before = (await listLessons(goal.id)).length;
    await deletePoint(userId, s.modules[0].id);
    const after = await loadSyllabus(syllabusId);
    expect(after.points).toHaveLength(6);
    expect(after.points.reduce((t, p) => t + p.weight, 0)).toBeCloseTo(100);
    expect((await listLessons(goal.id)).length).toBeLessThan(before);
  });

  it("导入大纲：相近的标为官方，其余新增，每条都能追溯到原文", async () => {
    const { userId, goal, syllabusId } = await builtGoal();
    const text = "# 函数\n二次函数\n指数函数与对数函数\n# 立体几何\n空间向量及其运算\n";
    await enqueueJob(userId, "syllabus_import", { goalId: goal.id, text });
    await queue.drain();
    const s = await loadSyllabus(syllabusId);
    const official = s.points.filter((p) => p.source === "official");
    expect(official.map((p) => p.name).sort()).toEqual(
      ["二次函数", "指数函数与对数函数", "空间向量及其运算"].sort(),
    );
    expect(official.every((p) => text.includes(p.sourceQuote!))).toBe(true);
    expect(s.modules.map((m) => m.name)).toContain("立体几何");
    expect(s.points.reduce((t, p) => t + p.weight, 0)).toBeCloseTo(100);
  });

  it("导入时，引用不在原文里的知识点会被拒绝", async () => {
    const { userId, goal, syllabusId } = await builtGoal();
    setMock("syllabus_extract", () => ({
      modules: [
        {
          name: "编造的模块",
          points: [{ name: "编造的点", description: "", requirement: "", quote: "原文没有这句" }],
        },
      ],
    }));
    const { id } = await enqueueJob(userId, "syllabus_import", {
      goalId: goal.id,
      text: "# 函数\n二次函数",
    });
    await queue.drain();
    expect((await getJob(userId, id)).output).toEqual({ matched: 0, added: 0, rejected: 1 });
    expect((await loadSyllabus(syllabusId)).points).toHaveLength(9);
  });
});

describe("课程", () => {
  it("打开时生成当前课并预生成后两课；重复打开不重复生成", async () => {
    const { userId, goal } = await builtGoal();
    const [first] = await listLessons(goal.id);
    const { jobId } = await openLesson(userId, first.id);
    await openLesson(userId, first.id);
    expect(jobId).toBeTruthy();
    expect(queue.pending).toHaveLength(3);
    await queue.drain();
    const list = await listLessons(goal.id);
    expect(list.filter((l) => l.status === "ready").map((l) => l.id)).toEqual(
      list.slice(0, 3).map((l) => l.id),
    );
    expect((await openLesson(userId, first.id)).jobId).toBeNull();
  });

  it("换个讲法只改一个块，可以恢复", async () => {
    const { userId, goal } = await builtGoal();
    const [first] = await listLessons(goal.id);
    await openLesson(userId, first.id);
    await queue.drain();
    const before = (await getLesson(userId, first.id)).blocks;
    await requestRewrite(userId, first.id, { blockId: before[1].id, mode: "another" });
    await queue.drain();
    const after = (await getLesson(userId, first.id)).blocks;
    expect(after.map((b, i) => JSON.stringify(b) === JSON.stringify(before[i]))).toEqual(
      before.map((_, i) => i !== 1),
    );
    await restoreBlock(userId, first.id, before[1].id);
    expect((await getLesson(userId, first.id)).blocks).toEqual(before);
    await expect(restoreBlock(userId, first.id, before[1].id)).rejects.toThrow(AppError);
  });

  it("超出预算时不预生成，当前课给出原因", async () => {
    const { userId, goal } = await builtGoal();
    await setBudgets(userId, { day: 0.01, month: null });
    await getDb().update(llmCalls).set({ cost: 1 }).where(eq(llmCalls.userId, userId));
    const [first] = await listLessons(goal.id);
    const { jobId } = await openLesson(userId, first.id);
    expect(queue.pending).toHaveLength(1);
    await queue.drain();
    expect((await getJob(userId, jobId!)).error).toContain("上限");
  });

  it("标记学完；没生成的课不能标记", async () => {
    const { userId, goal } = await builtGoal();
    const [first] = await listLessons(goal.id);
    await expect(setLessonCompleted(userId, first.id, true)).rejects.toThrow("还没有生成");
    await openLesson(userId, first.id);
    await queue.drain();
    await setLessonCompleted(userId, first.id, true);
    expect((await listGoals(userId))[0].lessonsDone).toBe(1);
  });
});

it("删除目标会清掉图谱；别的用户不能访问", async () => {
  const { userId, goal, syllabusId } = await builtGoal();
  const other = await createTestUser();
  await expect(getGoal(other, goal.id)).rejects.toThrow("不存在");
  await expect(deleteGoal(other, goal.id)).rejects.toThrow("不存在");
  await deleteGoal(userId, goal.id);
  expect((await loadSyllabus(syllabusId)).points).toHaveLength(0);
  const jobs = await getDb()
    .select()
    .from(generationJobs)
    .where(and(eq(generationJobs.userId, userId), gte(generationJobs.progress, 0)));
  expect(jobs.length).toBeGreaterThan(0);
});
