import { createGoal, getGoal } from "@/features/goals/service";
import { previewGoal } from "@/features/goals/submit";
import type { GoalSpec } from "@/features/goals/spec";
import { enableDemo } from "@/features/llm-settings/service";
import { loadSyllabus } from "@/features/syllabus/service";
import { createTestUser } from "@/test-utils";
import type { createTestQueue } from "@/worker/test-queue";

export const demoSpec: GoalSpec = {
  type: "exam",
  title: "高考数学 120 分",
  subject: "数学",
  examName: "高考",
  examVariant: "新课标 I 卷",
  examDate: "2099-06-07",
  deadline: null,
  targetScore: 120,
  totalScore: 150,
  currentLevel: "基础一般",
  dailyMinutes: 60,
  studyDays: [1, 2, 3, 4, 5, 6, 7],
  detailLevel: "normal",
  notes: "",
};

export async function createDemoGoal(userId: string, spec: GoalSpec) {
  const { outline } = await previewGoal(userId, spec, true);
  if (!outline) throw new Error("演示目标没有生成大纲");
  return createGoal(userId, outline.revision);
}

/** 用演示模型建好一个目标和图谱，供各模块的测试使用。 */
export async function createTestGoal(
  queue: ReturnType<typeof createTestQueue>,
  spec: Partial<GoalSpec> = {},
) {
  const userId = await createTestUser();
  await enableDemo(userId);
  const { id } = await createDemoGoal(userId, { ...demoSpec, ...spec });
  await queue.drain();
  const goal = await getGoal(userId, id);
  const { points, modules, edges } = await loadSyllabus(goal.syllabusId);
  return { userId, goal, goalId: id, syllabusId: goal.syllabusId, points, modules, edges };
}
