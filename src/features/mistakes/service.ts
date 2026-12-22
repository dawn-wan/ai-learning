import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { CAUSE_KEYS, CAUSES } from "@/core/causes";
import { batchSize, remainingToday, replayTraining } from "@/core/strengthen";
import { getDb } from "@/db";
import { attempts, goals, knowledgePoints, mistakes, questionKps, questions } from "@/db/schema";
import { createSession } from "@/features/practice/service";
import type { SessionItem } from "@/features/practice/types";
import { recalcMastery } from "@/features/progress/mastery";
import type { GenerateRequest } from "@/features/questions/pipeline";
import { answerText } from "@/features/questions/rules";
import type { VariantLevel } from "@/features/questions/types";
import { AppError, notFound } from "@/lib/errors";
import { studentAnswerText, studyDate, trainColumns } from "./sync";

export async function getMistake(userId: string, id: string) {
  const [row] = await getDb()
    .select()
    .from(mistakes)
    .where(and(eq(mistakes.id, id), eq(mistakes.userId, userId)));
  if (!row) throw notFound("错题");
  return row;
}

export const mistakeFilter = z.object({
  goalId: z.uuid().optional().catch(undefined),
  kpId: z.uuid().optional().catch(undefined),
  cause: z.enum(CAUSE_KEYS).optional().catch(undefined),
  status: z.enum(["open", "training", "mastered"]).optional().catch(undefined),
});

export async function listMistakes(userId: string, f: z.infer<typeof mistakeFilter>, limit = 100) {
  return getDb()
    .select({
      mistake: mistakes,
      question: questions,
      answer: attempts.answer,
      sessionId: attempts.sessionId,
      kpName: knowledgePoints.name,
      goalTitle: goals.title,
    })
    .from(mistakes)
    .innerJoin(questions, eq(mistakes.questionId, questions.id))
    .innerJoin(attempts, eq(mistakes.attemptId, attempts.id))
    .innerJoin(knowledgePoints, eq(mistakes.kpId, knowledgePoints.id))
    .innerJoin(goals, eq(mistakes.goalId, goals.id))
    .where(
      and(
        eq(mistakes.userId, userId),
        f.goalId ? eq(mistakes.goalId, f.goalId) : undefined,
        f.kpId ? eq(mistakes.kpId, f.kpId) : undefined,
        f.cause ? eq(mistakes.cause, f.cause) : undefined,
        f.status ? eq(mistakes.status, f.status) : undefined,
      ),
    )
    .orderBy(desc(mistakes.wrongAt))
    .limit(limit);
}

/** 筛选条件里可选的知识点，带错题数。 */
export function mistakePoints(userId: string, goalId?: string) {
  return getDb()
    .select({ id: knowledgePoints.id, name: knowledgePoints.name, n: count() })
    .from(mistakes)
    .innerJoin(knowledgePoints, eq(mistakes.kpId, knowledgePoints.id))
    .where(and(eq(mistakes.userId, userId), goalId ? eq(mistakes.goalId, goalId) : undefined))
    .groupBy(knowledgePoints.id)
    .orderBy(desc(count()));
}

export const mistakeUpdate = z.object({
  cause: z.enum(CAUSE_KEYS),
  analysis: z.string().trim().max(1000),
});

/** 用户改过的错因以用户为准，模型不再覆盖。 */
export async function updateMistake(
  userId: string,
  id: string,
  input: z.infer<typeof mistakeUpdate>,
) {
  const m = await getMistake(userId, id);
  await getDb().transaction(async (tx) => {
    await tx
      .update(mistakes)
      .set({ ...input, causeSource: "user" })
      .where(eq(mistakes.id, id));
    // 从「未分析」变为有错因后，归因系数会变化
    const kps = await tx
      .select({ id: questionKps.kpId })
      .from(questionKps)
      .where(eq(questionKps.questionId, m.questionId));
    await recalcMastery(userId, m.goalId, [...kps.map((k) => k.id), m.kpId], tx);
  });
}

/** 看完讲解，回到同类题。 */
export async function markRelearned(userId: string, id: string) {
  const m = await getMistake(userId, id);
  if (m.stage !== "relearn") return;
  const db = getDb();
  const date = await studyDate(db, userId, new Date());
  await db
    .update(mistakes)
    .set(trainColumns([...m.events, { type: "relearn", date }]))
    .where(eq(mistakes.id, id));
}

/** 出衍生题时传给模型的上下文：原题、错误作答和错因。 */
export async function variantRequest(
  userId: string,
  mistakeId: string,
  level: VariantLevel,
): Promise<NonNullable<GenerateRequest["variant"]>> {
  const m = await getMistake(userId, mistakeId);
  const [row] = await getDb()
    .select({ question: questions, answer: attempts.answer })
    .from(questions)
    .innerJoin(attempts, eq(attempts.id, m.attemptId))
    .where(eq(questions.id, m.questionId));
  return {
    questionId: m.questionId,
    level,
    stem: [row.question.stem, ...row.question.options.map((o) => `${o.key}. ${o.text}`)].join("\n"),
    answer: answerText(row.question.answer),
    wrongAnswer: studentAnswerText(row.answer, row.question),
    cause: m.cause ? CAUSES[m.cause] : "还没有分析",
    analysis: m.analysis,
  };
}

/** 一道错题接下来要练的题位。没有可练的返回空数组。 */
export async function trainingItems(
  userId: string,
  m: typeof mistakes.$inferSelect,
  today: string,
): Promise<SessionItem[]> {
  const state = replayTraining(m.events);
  const n = Math.min(batchSize(state), remainingToday(m.events, today));
  if (!n) return [];
  const level = state.stage as VariantLevel;
  const base = await trainingBase(m, level);
  if (!base) return [];
  const ready = await unusedVariants(m.questionId, level);
  return Array.from({ length: n }, (_, i) => ({ ...base, questionId: ready[i] ?? null }));
}

/** 衍生题和原题同知识点、同题型；迁移题难一级，因为做不下去而放弃的降一级。 */
export async function trainingBase(
  m: typeof mistakes.$inferSelect,
  level: VariantLevel,
): Promise<Omit<SessionItem, "questionId"> | null> {
  const [q] = await getDb()
    .select({ type: questions.type, difficulty: questions.difficulty, kpId: questionKps.kpId })
    .from(questions)
    .innerJoin(
      questionKps,
      and(eq(questionKps.questionId, questions.id), eq(questionKps.isPrimary, true)),
    )
    .where(eq(questions.id, m.questionId));
  if (!q) return null;
  const shift = level === "transfer" ? 1 : m.cause === "time" ? -1 : 0;
  return {
    kpId: q.kpId,
    type: q.type,
    difficulty: Math.min(5, Math.max(1, q.difficulty + shift)),
    mistakeId: m.id,
    level,
  };
}

/** 已经生成但没做过的衍生题。 */
export async function unusedVariants(questionId: string, level: VariantLevel): Promise<string[]> {
  const rows = await getDb()
    .select({ id: questions.id })
    .from(questions)
    .where(
      and(
        eq(questions.variantOf, questionId),
        eq(questions.variantLevel, level),
        inArray(questions.verifyStatus, ["verified", "doubtful"]),
        sql`not exists (select 1 from ${attempts} a where a.question_id = ${questions.id})`,
      ),
    )
    .orderBy(questions.createdAt);
  return rows.map((r) => r.id);
}

/** 开始强化一批错题（同一个目标）。 */
export async function startTraining(userId: string, ids: string[]) {
  const today = await studyDate(getDb(), userId, new Date());
  const list = await Promise.all(ids.map((id) => getMistake(userId, id)));
  if (new Set(list.map((m) => m.goalId)).size > 1) throw new AppError("一次只能强化一个目标的错题");
  const items = (await Promise.all(list.map((m) => trainingItems(userId, m, today)))).flat();
  if (!items.length) {
    const [m] = list;
    throw new AppError(
      m?.stage === "relearn"
        ? "这道错题连续做错，请先回看讲解"
        : m?.stage === "done"
          ? "这道错题已经攻克"
          : "今天这道错题已经练够了，明天再来效果更好",
    );
  }
  return createSession(userId, {
    goalId: list[0].goalId,
    mode: "mistake",
    title: `错题强化 · ${items.length} 题`,
    items,
  });
}
