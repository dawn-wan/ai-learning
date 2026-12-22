import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Cause } from "@/core/causes";
import { scoreRate } from "@/core/score";
import { replayTraining, type TrainEvent } from "@/core/strengthen";
import { getDb, type Tx } from "@/db";
import {
  attempts,
  gradings,
  kpEdges,
  knowledgePoints,
  mistakes,
  questionKps,
  questions,
  users,
  type CauseSource,
  type practiceSessions,
} from "@/db/schema";
import { enqueueJob } from "@/features/jobs/service";
import { recalcMastery } from "@/features/progress/mastery";
import { answerText } from "@/features/questions/rules";
import type { QuestionRow } from "@/features/questions/service";
import type { SessionItem, StudentAnswer } from "@/features/practice/types";
import { localDate } from "@/lib/time";
import { runTask } from "@/llm/gateway";
import { errorDiagnose } from "@/llm/tasks/diagnose";
import type { JobContext } from "@/worker/types";

type Attempt = typeof attempts.$inferSelect;
type Session = typeof practiceSessions.$inferSelect;
type Mistake = typeof mistakes.$inferSelect;

/** 得分率低于这个值算做错 */
export const PASS_RATE = 0.8;

export const isWrong = (a: Pick<Attempt, "score" | "maxScore" | "hintLevel">) =>
  a.hintLevel >= 3 || scoreRate(a.score ?? 0, a.maxScore) < PASS_RATE;

/** 不用模型就能确定的错因：选项绑定的典型错误，或放弃作答。 */
export function knownCause(
  q: Pick<QuestionRow, "options" | "answer">,
  a: StudentAnswer,
): { cause: Cause; source: CauseSource; analysis: string } | null {
  if (a.kind === "giveup") {
    return { cause: "time", source: "rule", analysis: "这道题没有作答。" };
  }
  if (a.kind !== "choice" || q.answer.kind !== "choice") return null;
  const { keys } = q.answer;
  const option =
    q.options.find((o) => a.keys.includes(o.key) && !keys.includes(o.key)) ??
    q.options.find((o) => keys.includes(o.key) && !a.keys.includes(o.key));
  if (!option?.cause || !option.mistake) return null;
  return { cause: option.cause, source: "option", analysis: option.mistake };
}

/** 事件变化后重放，得出阶段和状态。 */
export function trainColumns(events: TrainEvent[]) {
  const { stage } = replayTraining(events);
  return {
    events,
    stage,
    status: stage === "done" ? "mastered" : events.length ? "training" : "open",
  } as const;
}

const saveEvents = (tx: Tx, m: Mistake, events: TrainEvent[]) =>
  tx.update(mistakes).set(trainColumns(events)).where(eq(mistakes.id, m.id));

export async function studyDate(tx: Tx, userId: string, at: Date) {
  const [u] = await tx.select({ tz: users.timezone }).from(users).where(eq(users.id, userId));
  return localDate(u.tz, at);
}

/** 练习里针对某道错题的作答，更新那道错题的强化进度。改分时替换原事件后重放。 */
async function syncTraining(
  tx: Tx,
  userId: string,
  a: Attempt,
  item: SessionItem,
  review: boolean,
) {
  const [m] = await tx.select().from(mistakes).where(eq(mistakes.id, item.mistakeId!));
  if (!m) return;
  const index = m.events.findIndex((e) => e.type !== "relearn" && e.attemptId === a.id);
  const wrong = isWrong(a);
  const date = await studyDate(tx, userId, a.submittedAt);
  // 复习时做对不改变状态，做错则回到强化
  const next: TrainEvent | null = a.voided
    ? null
    : review
      ? wrong
        ? { type: "lapse", attemptId: a.id, date }
        : null
      : { type: "answer", attemptId: a.id, level: item.level!, correct: !wrong, date };
  const events = [...m.events];
  if (index >= 0) events.splice(index, 1, ...(next ? [next] : []));
  else if (next) events.push(next);
  await saveEvents(tx, m, events);
}

/**
 * 根据作答结果新增、更新或移除错题。
 * 返回需要重算掌握度的知识点，以及需要分析错因的错题。
 */
export async function syncMistake(
  tx: Tx,
  userId: string,
  a: Attempt,
  session: Session,
): Promise<{ mistakeId: string | null; kpIds: string[] }> {
  const item = session.items.find((i) => i.questionId === a.questionId);
  // 强化和复习用的是衍生题，只影响原错题的进度，不另外记错题
  if (item?.mistakeId) {
    await syncTraining(tx, userId, a, item, session.mode === "review");
    return { mistakeId: null, kpIds: [] };
  }
  // 摸底时大多还没学过，做错不进错题本
  if (session.mode === "placement") return { mistakeId: null, kpIds: [] };

  const [existing] = await tx
    .select()
    .from(mistakes)
    .where(and(eq(mistakes.goalId, a.goalId), eq(mistakes.questionId, a.questionId)));
  if (a.voided || !isWrong(a)) {
    // 只有这次作答产生的错题才移除：改分、作废，或申诉成功
    if (existing?.attemptId !== a.id || (existing.manual && !a.voided)) {
      return { mistakeId: null, kpIds: [] };
    }
    await tx.delete(mistakes).where(eq(mistakes.id, existing.id));
    return { mistakeId: null, kpIds: [existing.kpId] };
  }
  // 改了分但仍算做错：已有的分析继续有效
  if (existing?.attemptId === a.id) return { mistakeId: null, kpIds: [existing.kpId] };

  const [q] = await tx.select().from(questions).where(eq(questions.id, a.questionId));
  const [primary] = await tx
    .select({ kpId: questionKps.kpId })
    .from(questionKps)
    .where(and(eq(questionKps.questionId, q.id), eq(questionKps.isPrimary, true)));
  if (!primary) return { mistakeId: null, kpIds: [] };
  const known = knownCause(q, a.answer);
  const value = {
    attemptId: a.id,
    kpId: primary.kpId,
    cause: known?.cause ?? null,
    causeSource: known?.source ?? null,
    analysis: known?.analysis ?? "",
    wrongAt: a.submittedAt,
    manual: false,
    // 同一道题又做错，从头强化
    ...trainColumns([]),
  };
  const [row] = await tx
    .insert(mistakes)
    .values({ userId, goalId: a.goalId, questionId: q.id, ...value })
    .onConflictDoUpdate({ target: [mistakes.goalId, mistakes.questionId], set: value })
    .returning({ id: mistakes.id });
  return {
    mistakeId: known ? null : row.id,
    kpIds: [primary.kpId, existing?.kpId ?? primary.kpId],
  };
}

export const diagnoseJobKey = (mistakeId: string) => `diagnose:${mistakeId}`;

export async function requestDiagnosis(userId: string, mistakeId: string) {
  const job = await enqueueJob(
    userId,
    "mistake_diagnose",
    { mistakeId },
    diagnoseJobKey(mistakeId),
  );
  return { jobId: job.id };
}

export function studentAnswerText(a: StudentAnswer, q: Pick<QuestionRow, "options">): string {
  switch (a.kind) {
    case "choice":
      return a.keys
        .map((k) => `${k}. ${q.options.find((o) => o.key === k)?.text ?? ""}`)
        .join("\n");
    case "judge":
      return a.value ? "正确" : "错误";
    case "fill":
      return a.blanks.join("；");
    case "text":
      return a.text;
    case "giveup":
      return "没有作答";
  }
}

/** 用模型分析错因，并定位到具体的知识点（可以是前置知识点）。 */
export async function diagnoseMistake({
  userId,
  input,
}: Pick<JobContext<"mistake_diagnose">, "userId" | "input">) {
  const db = getDb();
  const [row] = await db
    .select({ mistake: mistakes, question: questions, attempt: attempts })
    .from(mistakes)
    .innerJoin(questions, eq(mistakes.questionId, questions.id))
    .innerJoin(attempts, eq(mistakes.attemptId, attempts.id))
    .where(and(eq(mistakes.id, input.mistakeId), eq(mistakes.userId, userId)));
  // 分析期间错题可能已经因为改分或作废被移除
  if (!row || row.mistake.causeSource === "user") return;
  const { mistake, question, attempt } = row;

  const own = await db
    .select({ id: questionKps.kpId, isPrimary: questionKps.isPrimary })
    .from(questionKps)
    .where(eq(questionKps.questionId, question.id));
  const before = await db
    .select({ id: kpEdges.fromKpId })
    .from(kpEdges)
    .where(
      inArray(
        kpEdges.toKpId,
        own.map((k) => k.id),
      ),
    );
  const ids = [...new Set([...own, ...before].map((k) => k.id))];
  const kps = await db
    .select({ id: knowledgePoints.id, name: knowledgePoints.name })
    .from(knowledgePoints)
    .where(inArray(knowledgePoints.id, ids));
  const codes = new Map(ids.map((id, i) => [`K${i + 1}`, kps.find((k) => k.id === id)!]));
  const [grading] = await db
    .select({ items: gradings.items })
    .from(gradings)
    .where(eq(gradings.attemptId, attempt.id))
    .orderBy(sql`${gradings.createdAt} desc`)
    .limit(1);

  const r = await runTask(userId, errorDiagnose, {
    stem: question.stem,
    options: question.options.map((o) => `${o.key}. ${o.text}`),
    answer: answerText(question.answer),
    steps: question.steps,
    studentAnswer: studentAnswerText(attempt.answer, question),
    lost: (grading?.items ?? [])
      .filter((i) => i.score < i.maxScore)
      .map((i) => `${i.point}：${i.reason}`),
    points: [...codes].map(([code, k]) => ({
      code,
      name: k.name,
      role: own.some((o) => o.id === k.id) ? "本题考查" : "前置知识",
    })),
  });
  const kpId = codes.get(r.pointCode)?.id ?? mistake.kpId;
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${mistake.goalId}::text, 0))`,
    );
    const updated = await tx
      .update(mistakes)
      .set({ cause: r.cause, causeSource: "model", analysis: r.analysis, kpId })
      .where(
        and(
          eq(mistakes.id, mistake.id),
          eq(mistakes.attemptId, attempt.id),
          sql`${mistakes.causeSource} is distinct from 'user'`,
        ),
      )
      .returning({ id: mistakes.id });
    if (updated.length) {
      await recalcMastery(
        userId,
        mistake.goalId,
        [...own.map((k) => k.id), mistake.kpId, kpId],
        tx,
      );
    }
  });
}

/** 查错题所在的课，用于「回看讲解」。 */
export async function lessonForPoint(goalId: string, kpId: string) {
  const { rows } = await getDb().execute<{ id: string; title: string }>(sql`
    select l.id, l.title from lessons l join lesson_kps lk on lk.lesson_id = l.id
    where l.goal_id = ${goalId} and lk.kp_id = ${kpId} limit 1`);
  return rows[0] ?? null;
}

export async function pointsOfQuestion(questionId: string) {
  return getDb()
    .select({ id: knowledgePoints.id, name: knowledgePoints.name })
    .from(questionKps)
    .innerJoin(knowledgePoints, eq(questionKps.kpId, knowledgePoints.id))
    .where(eq(questionKps.questionId, questionId))
    .orderBy(asc(knowledgePoints.sort));
}
