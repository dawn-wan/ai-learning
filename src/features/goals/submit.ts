import { countStudyDays } from "@/core/schedule";
import { runTask } from "@/llm/gateway";
import { goalEstimate } from "@/llm/tasks/goal";
import { reviewSpec } from "./safety";
import { createGoal, getGoal, today, updateGoal } from "./service";
import { describeSpec, type GoalSpec } from "./spec";

/** 按现在的安排到不了目标时的提醒。时间都是估算。 */
export type GapWarning = {
  date: string;
  /** 估计需要的小时数 */
  low: number;
  high: number;
  /** 到期前能学的小时数 */
  available: number;
  /** 至少要每天学多少分钟；没有学习日时为空 */
  dailyNeeded: number | null;
};

/** 估算到期前能不能从当前水平学到目标。估不出来时不提醒，也不影响创建。 */
export async function estimateGap(userId: string, spec: GoalSpec): Promise<GapWarning | null> {
  const date = spec.examDate ?? spec.deadline;
  if (!date) return null;
  const now = await today(userId);
  const r = await runTask(userId, goalEstimate, { spec: describeSpec(spec) }).catch(() => null);
  if (!r || r.low <= 0) return null;
  const days = countStudyDays(now, date, spec.studyDays);
  const available = Math.round((days * spec.dailyMinutes) / 60);
  if (available >= r.low) return null;
  return {
    date,
    low: Math.round(r.low),
    high: Math.round(r.high),
    available,
    dailyNeeded: days ? Math.ceil((r.low * 60) / days / 5) * 5 : null,
  };
}

/**
 * 检查后创建目标。时间明显不够时先返回提醒，用户看过后带 accept 再提交才创建。
 * 安全检查每次都做，不能靠 accept 跳过。
 */
export async function submitGoal(userId: string, spec: GoalSpec, accept: boolean) {
  const [limits, warning] = await Promise.all([
    reviewSpec(userId, spec),
    accept ? null : estimateGap(userId, spec),
  ]);
  if (warning) return { warning };
  return createGoal(userId, { ...spec, limits });
}

/** 会影响学习内容的文字。只改时间安排时不用重新检查。 */
const contentOf = (s: GoalSpec) =>
  JSON.stringify([s.title, s.subject, s.examName, s.examVariant, s.currentLevel, s.notes]);

export async function editGoal(userId: string, id: string, spec: GoalSpec) {
  const old = (await getGoal(userId, id)).spec;
  const limits =
    contentOf(old) === contentOf(spec) ? (old.limits ?? "") : await reviewSpec(userId, spec);
  await updateGoal(userId, id, { ...spec, limits });
}
