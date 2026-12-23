import type { goals } from "@/db/schema";
import { pointPriorities, weakPoints } from "@/features/progress/priority";
import { loadMastery } from "@/features/progress/queries";
import { loadSyllabus } from "@/features/syllabus/service";
import { predictFrom } from "./report";
import { listExams, type ExamListItem } from "./service";

/** 预测分的上限都够不到目标分时，差多少分、先补哪几个知识点。够得到或没有预测分时为空。 */
export async function loadTargetGap(
  userId: string,
  goal: Pick<typeof goals.$inferSelect, "id" | "syllabusId" | "targetScore" | "spec">,
  list?: ExamListItem[],
) {
  const target = goal.targetScore;
  if (!target) return null;
  const range = predictFrom(
    list ?? (await listExams(userId, goal.id)),
    goal.spec.totalScore,
  )?.range;
  if (!range || range.high >= target) return null;
  const { points, edges } = await loadSyllabus(goal.syllabusId);
  const mastery = await loadMastery(goal.id);
  const weak = weakPoints(points, mastery, pointPriorities(points, edges, mastery));
  return {
    low: range.low,
    high: range.high,
    target,
    short: target - range.high,
    weak: weak.slice(0, 3).map((p) => ({ id: p.id, name: p.name })),
  };
}
export type TargetGap = NonNullable<Awaited<ReturnType<typeof loadTargetGap>>>;
