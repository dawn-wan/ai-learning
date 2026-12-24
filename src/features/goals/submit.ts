import { randomUUID } from "node:crypto";
import { z } from "zod";
import { countStudyDays } from "@/core/schedule";
import { getDb } from "@/db";
import { goalOutlineDrafts } from "@/db/schema";
import { runTask } from "@/llm/gateway";
import { goalEstimate } from "@/llm/tasks/goal";
import { syllabusModules, type SyllabusModule } from "@/llm/tasks/syllabus";
import { checkGoalQuota, lockGoalUser } from "./quota";
import { assertSafeMaterial, reviewSpec } from "./safety";
import {
  assertGoalEditable,
  getGoal,
  getOutlineDraft,
  outlineChanged,
  today,
  updateGoal,
  validateGoalDates,
} from "./service";
import { describeSpec, goalSpecSchema, type GoalSpec } from "./spec";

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

export const outlineInput = z.object({ spec: goalSpecSchema, accept: z.boolean() });
export const confirmOutlineInput = z.object({ revision: z.uuid() });
export const reviseOutlineInput = confirmOutlineInput.extend({
  feedback: z.string().trim().min(1, "请填写修改意见").max(1000),
});

async function saveOutline(
  userId: string,
  spec: GoalSpec,
  modules: SyllabusModule[],
  previousRevision?: string,
) {
  return getDb().transaction(async (tx) => {
    await lockGoalUser(tx, userId);
    if (previousRevision) {
      const previous = await getOutlineDraft(userId, previousRevision, tx);
      if (previous.goalId) throw outlineChanged();
    }
    const revision = randomUUID();
    const draft = { revision, spec, modules, goalId: null, jobId: null };
    await tx
      .insert(goalOutlineDrafts)
      .values({ userId, ...draft })
      .onConflictDoUpdate({ target: goalOutlineDrafts.userId, set: draft });
    return { revision, modules };
  });
}

/** 检查目标和时间安排后生成大纲，等待用户确认。 */
export async function previewGoal(userId: string, spec: GoalSpec, accept: boolean) {
  await checkGoalQuota(userId, true);
  validateGoalDates(spec, await today(userId));
  const [limits, warning] = await Promise.all([
    reviewSpec(userId, spec),
    accept ? null : estimateGap(userId, spec),
  ]);
  if (warning) return { warning };
  const reviewed = { ...spec, limits };
  const { modules } = await runTask(userId, syllabusModules, { spec: describeSpec(reviewed) });
  return { outline: await saveOutline(userId, reviewed, modules) };
}

export async function reviseGoalOutline(
  userId: string,
  { revision, feedback }: z.infer<typeof reviseOutlineInput>,
) {
  const draft = await getOutlineDraft(userId, revision);
  if (draft.goalId) throw outlineChanged();
  await checkGoalQuota(userId, true);
  await assertSafeMaterial(userId, feedback);
  const { modules } = await runTask(userId, syllabusModules, {
    spec: describeSpec(draft.spec),
    revision: { modules: draft.modules, feedback },
  });
  return saveOutline(userId, draft.spec, modules, revision);
}

/** 会影响学习内容的文字。只改时间安排时不用重新检查。 */
const contentOf = (s: GoalSpec) =>
  JSON.stringify([s.title, s.subject, s.examName, s.examVariant, s.currentLevel, s.notes]);

export async function editGoal(userId: string, id: string, spec: GoalSpec) {
  const goal = await getGoal(userId, id);
  assertGoalEditable(goal);
  await checkGoalQuota(userId, false);
  const old = goal.spec;
  const limits =
    contentOf(old) === contentOf(spec) ? (old.limits ?? "") : await reviewSpec(userId, spec);
  await updateGoal(userId, id, { ...spec, limits });
}
