import { and, asc, count, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { generationJobs, goals, lessons, syllabi, users } from "@/db/schema";
import { enqueueJob, findActiveJob } from "@/features/jobs/service";
import { AppError, notFound } from "@/lib/errors";
import { localDate } from "@/lib/time";
import { runTask } from "@/llm/gateway";
import { goalClarify, goalFinalize } from "@/llm/tasks/goal";
import { reviewGoal } from "./safety";
import { GAOKAO_VARIANTS, isGaokao, type GoalSpec } from "./spec";

export async function today(userId: string): Promise<string> {
  const [u] = await getDb().select({ tz: users.timezone }).from(users).where(eq(users.id, userId));
  return localDate(u.tz);
}

export const clarifyInput = z.object({
  text: z.string().trim().min(2, "请说说你想学什么").max(500),
});

/** 不知道就没法安排内容的问题，必须回答 */
const REQUIRED = new Set(["examVariant", "examDate", "targetScore", "currentLevel", "scope"]);

export async function clarifyGoal(userId: string, text: string) {
  const date = await today(userId);
  const [{ suggestions }, r] = await Promise.all([
    reviewGoal(userId, text),
    runTask(userId, goalClarify, { text, today: date }),
  ]);
  // 卷别是硬性要求，不依赖模型是否想起来问
  const gaokao = r.type === "exam" && isGaokao(text + r.examName);
  const others = r.questions.filter((q) => q.field !== "examVariant");
  const variant = gaokao
    ? {
        field: "examVariant" as const,
        question: "你参加哪种卷别的高考？",
        options: GAOKAO_VARIANTS,
      }
    : r.questions.find((q) => q.field === "examVariant");
  const questions = [...(variant ? [variant] : []), ...others].slice(0, 5);
  return {
    ...r,
    /** 目标太空泛时给出的具体方向，选了才能继续 */
    suggestions,
    questions: questions.map((q) => ({ ...q, required: REQUIRED.has(q.field) })),
  };
}

export const finalizeInput = clarifyInput.extend({
  answers: z
    .array(
      z.object({
        field: z.string().max(50),
        question: z.string().max(500),
        answer: z.string().trim().max(500),
      }),
    )
    .max(10),
});

/** 生成目标卡片草稿。模型不确定的字段留空，由用户补全。 */
export async function draftGoal(
  userId: string,
  input: z.infer<typeof finalizeInput>,
): Promise<GoalSpec> {
  const r = await runTask(userId, goalFinalize, { ...input, today: await today(userId) });
  const exam = r.type === "exam";
  const answered = input.answers.find((a) => a.field === "examVariant")?.answer;
  return {
    type: r.type,
    title: r.title || input.text.slice(0, 40),
    subject: r.subject,
    examName: exam ? r.examName || null : null,
    examVariant: exam ? answered || r.examVariant || null : null,
    examDate: exam && /^\d{4}-\d{2}-\d{2}$/.test(r.examDate) ? r.examDate : null,
    deadline: !exam && /^\d{4}-\d{2}-\d{2}$/.test(r.deadline) ? r.deadline : null,
    targetScore: exam && r.targetScore > 0 ? r.targetScore : null,
    totalScore: exam && r.totalScore > 0 ? r.totalScore : null,
    currentLevel: r.currentLevel,
    dailyMinutes: Math.min(720, Math.max(10, Math.round(r.dailyMinutes || 60))),
    studyDays: [1, 2, 3, 4, 5, 6, 7],
    detailLevel: "normal",
    notes: r.notes,
  };
}

const specColumns = (spec: GoalSpec) => ({
  type: spec.type,
  title: spec.title,
  spec,
  examDate: spec.examDate,
  targetScore: spec.targetScore,
  dailyMinutes: spec.dailyMinutes,
});

export const syllabusJobKey = (goalId: string) => `syllabus:${goalId}`;

export async function createGoal(userId: string, spec: GoalSpec) {
  const now = await today(userId);
  if (spec.examDate && spec.examDate <= now) throw new AppError("考试日期必须在今天之后");
  if (spec.deadline && spec.deadline <= now) throw new AppError("完成日期必须在今天之后");
  const goalId = await getDb().transaction(async (tx) => {
    const [s] = await tx
      .insert(syllabi)
      .values({ userId, subject: spec.subject, title: spec.title })
      .returning({ id: syllabi.id });
    const [g] = await tx
      .insert(goals)
      .values({ userId, syllabusId: s.id, ...specColumns(spec) })
      .returning({ id: goals.id });
    return g.id;
  });
  const job = await enqueueJob(userId, "syllabus_build", { goalId }, syllabusJobKey(goalId));
  return { id: goalId, jobId: job.id };
}

export async function updateGoal(userId: string, id: string, spec: GoalSpec) {
  const goal = await getGoal(userId, id);
  if (spec.examDate && spec.examDate !== goal.examDate && spec.examDate <= (await today(userId))) {
    throw new AppError("考试日期必须在今天之后");
  }
  const { deadline } = spec;
  if (deadline && deadline !== goal.spec.deadline && deadline <= (await today(userId))) {
    throw new AppError("完成日期必须在今天之后");
  }
  await getDb().update(goals).set(specColumns(spec)).where(eq(goals.id, id));
}

export async function setGoalArchived(userId: string, id: string, archived: boolean) {
  await getGoal(userId, id);
  await getDb()
    .update(goals)
    .set({ status: archived ? "archived" : "active" })
    .where(and(eq(goals.id, id), ne(goals.status, "building")));
}

export async function deleteGoal(userId: string, id: string) {
  const goal = await getGoal(userId, id);
  await getDb().transaction(async (tx) => {
    await tx.delete(goals).where(eq(goals.id, id));
    const [other] = await tx
      .select({ id: goals.id })
      .from(goals)
      .where(eq(goals.syllabusId, goal.syllabusId))
      .limit(1);
    if (!other) await tx.delete(syllabi).where(eq(syllabi.id, goal.syllabusId));
  });
}

export async function getGoal(userId: string, id: string) {
  const [goal] = await getDb()
    .select()
    .from(goals)
    .where(and(eq(goals.id, id), eq(goals.userId, userId)));
  if (!goal) throw notFound("目标");
  return goal;
}

export async function listGoals(userId: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(goals)
    .where(eq(goals.userId, userId))
    .orderBy(asc(sql`${goals.status} = 'archived'`), desc(goals.createdAt));
  if (!rows.length) return [];
  const progress = await db
    .select({
      goalId: lessons.goalId,
      total: count(),
      done: count(lessons.completedAt),
    })
    .from(lessons)
    .where(
      inArray(
        lessons.goalId,
        rows.map((g) => g.id),
      ),
    )
    .groupBy(lessons.goalId);
  return rows.map((g) => {
    const p = progress.find((x) => x.goalId === g.id);
    return { ...g, lessonsTotal: p?.total ?? 0, lessonsDone: p?.done ?? 0 };
  });
}

/** 最近一次图谱任务，失败的也返回，页面上可以重试。 */
export async function latestSyllabusJob(userId: string, goalId: string) {
  const [job] = await getDb()
    .select({ id: generationJobs.id })
    .from(generationJobs)
    .where(
      and(eq(generationJobs.userId, userId), eq(generationJobs.dedupeKey, syllabusJobKey(goalId))),
    )
    .orderBy(desc(generationJobs.createdAt))
    .limit(1);
  return job?.id ?? null;
}

/** 正在进行的图谱任务（生成或导入大纲）。 */
export const activeSyllabusJob = (userId: string, goalId: string) =>
  findActiveJob(userId, syllabusJobKey(goalId));
