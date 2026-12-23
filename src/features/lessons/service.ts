import { and, asc, eq, gt, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { knowledgePoints, lessonKps, lessons } from "@/db/schema";
import { getGoal } from "@/features/goals/service";
import { describeSpec } from "@/features/goals/spec";
import { enqueueJob } from "@/features/jobs/service";
import { findExcerpts } from "@/features/materials/service";
import { AppError, notFound } from "@/lib/errors";
import { newId } from "@/lib/id";
import { getBudgetStatus } from "@/llm/budget";
import { runTask } from "@/llm/gateway";
import { blockRewrite, lessonWrite } from "@/llm/tasks/lesson";
import type { JobContext } from "@/worker/types";
import { REWRITE_MODES, type LessonBlock, type RewriteMode } from "./blocks";

/** 打开一课时，预先生成后面几课。 */
const PREFETCH = 2;

export async function getLesson(userId: string, id: string) {
  const db = getDb();
  const [lesson] = await db
    .select()
    .from(lessons)
    .where(and(eq(lessons.id, id), eq(lessons.userId, userId)));
  if (!lesson) throw notFound("课程");
  const kps = await db
    .select({
      id: knowledgePoints.id,
      name: knowledgePoints.name,
      description: knowledgePoints.description,
      requirement: knowledgePoints.requirement,
      source: knowledgePoints.source,
    })
    .from(lessonKps)
    .innerJoin(knowledgePoints, eq(lessonKps.kpId, knowledgePoints.id))
    .where(eq(lessonKps.lessonId, id))
    .orderBy(asc(knowledgePoints.sort));
  return { ...lesson, kps };
}

export function listLessons(goalId: string) {
  return getDb()
    .select({
      id: lessons.id,
      title: lessons.title,
      status: lessons.status,
      sort: lessons.sort,
      estMinutes: lessons.estMinutes,
      completedAt: lessons.completedAt,
      kpIds: sql<
        string[]
      >`array(select lk.kp_id from lesson_kps lk where lk.lesson_id = ${lessons}.id)`,
      // 单表查询的字段里，${lessons.id} 会变成不带表名的 "id"，在子查询里指向别的表，所以写成 ${lessons}.id
      moduleId: sql<string>`(select kp.parent_id from lesson_kps lk join knowledge_points kp on kp.id = lk.kp_id where lk.lesson_id = ${lessons}.id limit 1)`,
    })
    .from(lessons)
    .where(eq(lessons.goalId, goalId))
    .orderBy(asc(lessons.sort));
}

const lessonJobKey = (id: string) => `lesson:${id}`;

/** 打开课程：没生成就开始生成，并预生成后两课。返回当前课的任务 id。 */
export async function openLesson(userId: string, id: string) {
  const lesson = await getLesson(userId, id);
  const enqueue = (lessonId: string) =>
    enqueueJob(userId, "lesson_generate", { lessonId }, lessonJobKey(lessonId));
  const jobId = lesson.status === "pending" ? (await enqueue(id)).id : null;
  const overBudget = (await getBudgetStatus(userId)).some((b) => b.level === "exceeded");
  if (!overBudget) {
    const next = await getDb()
      .select({ id: lessons.id, status: lessons.status })
      .from(lessons)
      .where(and(eq(lessons.goalId, lesson.goalId), gt(lessons.sort, lesson.sort)))
      .orderBy(asc(lessons.sort))
      .limit(PREFETCH);
    for (const n of next) if (n.status === "pending") await enqueue(n.id);
  }
  return { jobId, prefetch: !overBudget };
}

export async function generateLesson({ userId, input, report }: JobContext<"lesson_generate">) {
  const lesson = await getLesson(userId, input.lessonId);
  if (lesson.status === "ready") return;
  await report(0.1, "编写课程");
  const goal = await getGoal(userId, lesson.goalId);
  const learned = await getDb()
    .select({ name: knowledgePoints.name })
    .from(lessons)
    .innerJoin(lessonKps, eq(lessonKps.lessonId, lessons.id))
    .innerJoin(knowledgePoints, eq(lessonKps.kpId, knowledgePoints.id))
    .where(and(eq(lessons.goalId, goal.id), isNotNull(lessons.completedAt)))
    .limit(80);
  const excerpts = await findExcerpts(
    userId,
    goal.syllabusId,
    lesson.kps.map((k) => `${k.name}\n${k.description}`).join("\n"),
    6,
  );
  const r = await runTask(userId, lessonWrite, {
    spec: describeSpec(goal.spec),
    points: lesson.kps.map(({ name, description, requirement }) => ({
      name,
      description,
      requirement,
    })),
    learned: learned.map((l) => l.name),
    materials: excerpts.list,
  });
  const blocks: LessonBlock[] = r.blocks.map((b) => ({
    ...b,
    refs: excerpts.resolve(b.refs),
    id: newId(),
    history: [],
  }));
  await getDb()
    .update(lessons)
    .set({ title: r.title, blocks, status: "ready", promptVersion: lessonWrite.version })
    .where(eq(lessons.id, lesson.id));
}

export const rewriteInput = z.object({
  blockId: z.string(),
  mode: z.enum(Object.keys(REWRITE_MODES) as [RewriteMode, ...RewriteMode[]]),
});

export async function requestRewrite(
  userId: string,
  lessonId: string,
  input: z.infer<typeof rewriteInput>,
) {
  await getLesson(userId, lessonId);
  const job = await enqueueJob(
    userId,
    "block_rewrite",
    { lessonId, ...input },
    `block:${lessonId}:${input.blockId}`,
  );
  return { jobId: job.id };
}

/** 在事务里只改一个内容块，避免覆盖同时进行的其他修改。 */
async function editBlock(
  userId: string,
  lessonId: string,
  blockId: string,
  edit: (b: LessonBlock) => LessonBlock,
) {
  await getDb().transaction(async (tx) => {
    const [row] = await tx
      .select({ blocks: lessons.blocks })
      .from(lessons)
      .where(and(eq(lessons.id, lessonId), eq(lessons.userId, userId)))
      .for("update");
    const target = row?.blocks.find((b) => b.id === blockId);
    if (!target) throw notFound("内容块");
    await tx
      .update(lessons)
      .set({ blocks: row.blocks.map((b) => (b.id === blockId ? edit(target) : b)) })
      .where(eq(lessons.id, lessonId));
  });
}

export async function rewriteBlock({ userId, input, report }: JobContext<"block_rewrite">) {
  const lesson = await getLesson(userId, input.lessonId);
  const block = lesson.blocks.find((b) => b.id === input.blockId);
  if (!block) throw notFound("内容块");
  await report(0.2, REWRITE_MODES[input.mode]);
  const old = { title: block.title, content: block.content, steps: block.steps };
  const next = await runTask(userId, blockRewrite, {
    mode: input.mode,
    points: lesson.kps.map((k) => k.name),
    type: block.type,
    block: old,
  });
  await editBlock(userId, lesson.id, block.id, (b) => ({
    ...b,
    ...next,
    history: [...b.history, { title: b.title, content: b.content, steps: b.steps }].slice(-10),
  }));
}

/** 恢复到上一个版本。被换下来的版本不保留。 */
export async function restoreBlock(userId: string, lessonId: string, blockId: string) {
  await editBlock(userId, lessonId, blockId, (b) => {
    const previous = b.history.at(-1);
    if (!previous) throw new AppError("没有更早的版本");
    return { ...b, ...previous, history: b.history.slice(0, -1) };
  });
}

export async function setLessonCompleted(userId: string, id: string, completed: boolean) {
  const lesson = await getLesson(userId, id);
  if (lesson.status !== "ready") throw new AppError("课程还没有生成");
  await getDb()
    .update(lessons)
    .set({ completedAt: completed ? (lesson.completedAt ?? new Date()) : null })
    .where(eq(lessons.id, id));
}
