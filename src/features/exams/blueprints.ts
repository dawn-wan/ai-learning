import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { sectionsTotal } from "@/core/exam";
import { getDb } from "@/db";
import { examBlueprints } from "@/db/schema";
import { getGoal } from "@/features/goals/service";
import { describeSpec } from "@/features/goals/spec";
import { enqueueJob } from "@/features/jobs/service";
import { QUESTION_TYPE_KEYS } from "@/features/questions/types";
import { loadSyllabus } from "@/features/syllabus/service";
import { AppError, notFound } from "@/lib/errors";
import { runTask } from "@/llm/gateway";
import { blueprintDraft } from "@/llm/tasks/exam";
import type { JobContext } from "@/worker/types";

const level = z.number().int().min(1).max(5);

export const blueprintInput = z.object({
  name: z.string().trim().min(1, "请填写蓝图名称").max(80),
  durationMin: z.number().int().min(5, "时长至少 5 分钟").max(300, "时长最多 300 分钟"),
  sections: z
    .array(
      z.object({
        name: z.string().trim().min(1, "请填写每个部分的名称").max(40),
        type: z.enum(QUESTION_TYPE_KEYS),
        scores: z
          .array(z.number().positive("每题分值必须大于 0").max(100, "每题最多 100 分"))
          .min(1, "每个部分至少 1 题"),
        from: level,
        to: level,
      }),
    )
    .min(1, "至少要有一个部分")
    .max(10, "最多 10 个部分")
    .refine((s) => s.flatMap((x) => x.scores).length <= 100, "一张卷子最多 100 题"),
  /** 用户已经对照官方说明核对过 */
  confirmed: z.boolean(),
});
export type BlueprintInput = z.infer<typeof blueprintInput>;
export type Blueprint = typeof examBlueprints.$inferSelect;

export const listBlueprints = (goalId: string) =>
  getDb()
    .select()
    .from(examBlueprints)
    .where(eq(examBlueprints.goalId, goalId))
    .orderBy(asc(examBlueprints.createdAt));

export async function getBlueprint(userId: string, id: string): Promise<Blueprint> {
  const [row] = await getDb()
    .select()
    .from(examBlueprints)
    .where(and(eq(examBlueprints.id, id), eq(examBlueprints.userId, userId)));
  if (!row) throw notFound("考试蓝图");
  return row;
}

export const blueprintJobKey = (goalId: string) => `blueprint:${goalId}`;

export async function requestBlueprint(userId: string, goalId: string) {
  const goal = await getGoal(userId, goalId);
  if (goal.status === "building") throw new AppError("课程还在生成，完成后再准备模考");
  const job = await enqueueJob(userId, "blueprint_draft", { goalId }, blueprintJobKey(goalId));
  return { jobId: job.id };
}

/** AI 起草蓝图。起草的内容未经核对，确认之前不能用来考试。 */
export async function draftBlueprint({ userId, input, report }: JobContext<"blueprint_draft">) {
  const goal = await getGoal(userId, input.goalId);
  const { modules } = await loadSyllabus(goal.syllabusId);
  await report(0.2, "整理试卷结构");
  const r = await runTask(userId, blueprintDraft, {
    spec: describeSpec(goal.spec),
    totalScore: goal.type === "exam" ? goal.spec.totalScore : null,
    modules: modules.map((m) => ({ name: m.name, weight: Math.round(m.weight) })),
  });
  const full = goal.spec.totalScore;
  const [row] = await getDb()
    .insert(examBlueprints)
    .values({
      userId,
      goalId: goal.id,
      name: r.name,
      durationMin: r.durationMin,
      sections: r.sections.map(({ easiest, hardest, ...s }) => ({
        ...s,
        from: Math.min(easiest, hardest),
        to: Math.max(easiest, hardest),
      })),
      note:
        full && full !== r.totalScore
          ? `${r.note}\n总分 ${r.totalScore} 和目标里填写的满分 ${full} 不同，请核对。`
          : r.note,
    })
    .returning({ id: examBlueprints.id });
  return { blueprintId: row.id };
}

/** 不用 AI，从一份简单的结构开始自己填。 */
export async function createBlueprint(userId: string, goalId: string) {
  const goal = await getGoal(userId, goalId);
  const [row] = await getDb()
    .insert(examBlueprints)
    .values({
      userId,
      goalId: goal.id,
      name: `${goal.title.slice(0, 60)} 模考`,
      durationMin: 60,
      sections: [
        { name: "单选题", type: "single", scores: Array(8).fill(5), from: 1, to: 4 },
        { name: "填空题", type: "fill", scores: Array(4).fill(5), from: 2, to: 4 },
      ],
      note: "",
    })
    .returning({ id: examBlueprints.id });
  return row;
}

export async function updateBlueprint(userId: string, id: string, input: BlueprintInput) {
  await getBlueprint(userId, id);
  const sections = input.sections.map((s) => ({
    ...s,
    from: Math.min(s.from, s.to),
    to: Math.max(s.from, s.to),
  }));
  await getDb()
    .update(examBlueprints)
    .set({ ...input, sections })
    .where(eq(examBlueprints.id, id));
}

/** 已经考过的记录会保留，只是不再关联蓝图。 */
export async function deleteBlueprint(userId: string, id: string) {
  await getBlueprint(userId, id);
  await getDb().delete(examBlueprints).where(eq(examBlueprints.id, id));
}

export const blueprintFacts = (b: Pick<Blueprint, "sections" | "durationMin">) => ({
  total: sectionsTotal(b.sections),
  count: b.sections.reduce((s, x) => s + x.scores.length, 0),
  durationMin: b.durationMin,
});
