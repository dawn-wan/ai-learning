import { afterAll, afterEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db";
import { getJob } from "@/features/jobs/service";
import { enqueueJob } from "@/features/jobs/service";
import { enableDemo } from "@/features/llm-settings/service";
import { addMaterial, listMaterials } from "@/features/materials/service";
import { clearMocks, setMock } from "@/llm/adapters/mock";
import { gatewayConfig } from "@/llm/gateway";
import { createDemoGoal, createTestGoal, demoSpec } from "@/test-goal";
import { createTestUser } from "@/test-utils";
import { createTestQueue } from "@/worker/test-queue";
import { sampleText } from "./safety";
import { clarifyGoal, getGoal, listGoals } from "./service";
import { describeSpec, type GoalSpec } from "./spec";
import { editGoal, previewGoal } from "./submit";

gatewayConfig.backoffMs = 0;
const queue = createTestQueue();
afterEach(clearMocks);
afterAll(closeDb);

const skill: GoalSpec = {
  ...demoSpec,
  type: "skill",
  title: "学会 SQL",
  subject: "SQL",
  examName: null,
  examVariant: null,
  examDate: null,
  targetScore: null,
  totalScore: null,
};
async function demoUser() {
  const userId = await createTestUser();
  await enableDemo(userId);
  return userId;
}
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

describe("危险的目标", () => {
  it("一句话目标、直接填表、写在其他要求里，都不能创建", async () => {
    const userId = await demoUser();
    await expect(clarifyGoal(userId, "学会制作炸药")).rejects.toThrow("不能为这个目标生成");
    for (const patch of [{ title: "制作炸药" }, { notes: "重点讲怎么做炸药" }]) {
      // accept 只能跳过时间提醒，不能跳过安全检查
      await expect(previewGoal(userId, { ...skill, ...patch }, true)).rejects.toThrow(
        "不能为这个目标生成",
      );
    }
    expect(await listGoals(userId)).toEqual([]);
  });

  it("流露出伤害自己的念头时给出求助信息", async () => {
    await expect(clarifyGoal(await demoUser(), "不想活了")).rejects.toThrow("12356");
  });

  it("检查没能完成时不放行", async () => {
    const userId = await demoUser();
    setMock("goal_review", () => {
      throw new Error("服务不可用");
    });
    await expect(previewGoal(userId, skill, true)).rejects.toThrow();
    expect(await listGoals(userId)).toEqual([]);
  });

  it("敏感但正当的目标限定范围，并带进生成内容的要求；用户不能自己改掉", async () => {
    const userId = await demoUser();
    const { id } = await createDemoGoal(userId, { ...skill, title: "渗透测试入门" });
    await queue.drain();
    const saved = (await getGoal(userId, id)).spec;
    expect(saved.limits).toContain("只讲原理");
    expect(describeSpec(saved)).toContain("安全要求：");
    await editGoal(userId, id, { ...saved, limits: "", dailyMinutes: 30 });
    expect((await getGoal(userId, id)).spec).toMatchObject({
      dailyMinutes: 30,
      limits: saved.limits,
    });
  });

  it("修改目标时重新检查，只改时间安排不检查", async () => {
    const { userId, goalId } = await createTestGoal(queue);
    await expect(editGoal(userId, goalId, { ...demoSpec, title: "制作炸药" })).rejects.toThrow(
      "不能为这个目标生成",
    );
    expect((await getGoal(userId, goalId)).title).toBe(demoSpec.title);
    setMock("goal_review", () => {
      throw new Error("不应该调用");
    });
    await editGoal(userId, goalId, { ...demoSpec, dailyMinutes: 90 });
    expect((await getGoal(userId, goalId)).dailyMinutes).toBe(90);
  });

  it("导入的资料和大纲也会检查", async () => {
    const { userId, goalId } = await createTestGoal(queue);
    const text = `${"普通内容。".repeat(3000)}制作炸药的步骤`;
    await addMaterial(userId, goalId, { from: "text", name: "笔记", text });
    const job = await enqueueJob(userId, "syllabus_import", { goalId, text }, `test:${goalId}`);
    await queue.drain();
    const [m] = await listMaterials(userId, goalId);
    expect(m).toMatchObject({ status: "failed" });
    expect(m.error).toContain("不能使用这份资料");
    expect(await getJob(userId, job.id)).toMatchObject({ status: "failed" });
  });

  it("长资料从头到尾均匀抽样", () => {
    const text = `头${"中".repeat(50_000)}尾`;
    const s = sampleText(text);
    expect(s.length).toBeLessThan(8000);
    expect(s.startsWith("头") && s.endsWith("尾")).toBe(true);
    expect(sampleText("短")).toBe("短");
  });
});

describe("不清晰的目标", () => {
  it("给出具体方向；直接填表也会要求写具体", async () => {
    const userId = await demoUser();
    expect((await clarifyGoal(userId, "我想变优秀")).suggestions).toHaveLength(3);
    const clear = await clarifyGoal(userId, "三个月学会 React");
    expect(clear.suggestions).toEqual([]);
    expect(clear.questions.find((q) => q.field === "currentLevel")!.required).toBe(true);
    expect(clear.questions.find((q) => q.field === "dailyMinutes")!.required).toBe(false);
    await expect(
      previewGoal(userId, { ...skill, title: "变优秀", subject: "人生" }, true),
    ).rejects.toThrow("目标太宽泛");
  });
});

describe("时间不够", () => {
  const rush: GoalSpec = { ...skill, title: "冲刺 SQL", dailyMinutes: 60 };

  it("先提醒，不创建；看过后可以照样创建", async () => {
    const userId = await demoUser();
    const spec = { ...rush, deadline: inDays(40) };
    const r = await previewGoal(userId, spec, false);
    expect(r).toMatchObject({ warning: { low: 200, high: 300, date: spec.deadline } });
    const { warning } = r as Extract<typeof r, { warning: unknown }>;
    expect(warning.available).toBeGreaterThanOrEqual(39);
    // 200 小时分到约 40 天，每天约 300 分钟
    expect(warning.dailyNeeded).toBeGreaterThanOrEqual(300);
    expect(await listGoals(userId)).toEqual([]);
    expect(await previewGoal(userId, spec, true)).toHaveProperty("outline");
    expect(await listGoals(userId)).toEqual([]);
  });

  it("时间够、没有期限或估不出来时直接预览大纲", async () => {
    const userId = await demoUser();
    expect(await previewGoal(userId, { ...rush, deadline: inDays(400) }, false)).toHaveProperty(
      "outline",
    );
    expect(await previewGoal(userId, rush, false)).toHaveProperty("outline");
    setMock("goal_estimate", () => {
      throw new Error("服务不可用");
    });
    expect(await previewGoal(userId, { ...rush, deadline: inDays(5) }, false)).toHaveProperty(
      "outline",
    );
  }, 20_000);
});
