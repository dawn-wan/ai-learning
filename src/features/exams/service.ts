import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { GRACE_MS } from "@/core/exam";
import { getDb } from "@/db";
import { attempts, mistakes, practiceSessions, questions } from "@/db/schema";
import { enqueueJob } from "@/features/jobs/service";
import { diagnoseMistake } from "@/features/mistakes/sync";
import {
  applyGrade,
  gradeObjective,
  gradeText,
  loadAttempt,
  type Grade,
} from "@/features/practice/grading";
import {
  ANSWER_KIND,
  latestSessionJob,
  publicQuestion,
  studentAnswer,
} from "@/features/practice/service";
import { AppError, notFound } from "@/lib/errors";
import { mapLimit } from "@/lib/map-limit";
import type { JobContext } from "@/worker/types";
import { writeExamSummary } from "./report";
import type { ExamDraft, ExamStatus } from "./types";

type ExamRow = typeof practiceSessions.$inferSelect;

async function getExamRow(userId: string, id: string): Promise<ExamRow> {
  const [row] = await getDb()
    .select()
    .from(practiceSessions)
    .where(
      and(
        eq(practiceSessions.id, id),
        eq(practiceSessions.userId, userId),
        eq(practiceSessions.mode, "exam"),
      ),
    );
  if (!row) throw notFound("模考");
  return row;
}

const statusOf = (s: ExamRow): ExamStatus =>
  s.status === "active" ? (s.startedAt ? "running" : "ready") : s.status;

const isOverdue = (s: ExamRow) =>
  s.status === "active" && !!s.deadlineAt && Date.now() > s.deadlineAt.getTime() + GRACE_MS;

/**
 * 考试页需要的全部状态。开始之前不返回题目；考试中不返回提示、答案和对错。
 * 剩余时间由服务器算出，页面只负责倒数，改本机时间没有影响。
 */
export async function getExam(userId: string, id: string) {
  let row = await getExamRow(userId, id);
  if (isOverdue(row)) {
    await submitExam(userId, id);
    row = await getExamRow(userId, id);
  }
  const status = statusOf(row);
  const running = status === "running";
  const ids = row.items.flatMap((i) => i.questionId ?? []);
  const list =
    running && ids.length
      ? await getDb().select().from(questions).where(inArray(questions.id, ids))
      : [];
  return {
    id: row.id,
    goalId: row.goalId,
    title: row.title,
    status,
    durationMin: row.durationMin!,
    count: row.items.length,
    totalScore: row.items.reduce((s, i) => s + (i.score ?? 0), 0),
    jobId: status === "preparing" ? await latestSessionJob(userId, id) : null,
    remainingMs: running ? Math.max(0, row.deadlineAt!.getTime() - Date.now()) : null,
    drafts: running ? row.drafts : {},
    questions: running
      ? row.items.flatMap((item) => {
          const q = list.find((x) => x.id === item.questionId);
          if (!q) return [];
          const { id, type, stem, options, blankCount } = publicQuestion(q);
          return [
            { id, type, stem, options, blankCount, section: item.section!, score: item.score! },
          ];
        })
      : [],
  };
}

export type ExamState = Awaited<ReturnType<typeof getExam>>;

/** 开始考试，从这一刻起由服务器计时。重复调用不会重新计时。 */
export async function startExam(userId: string, id: string) {
  const row = await getExamRow(userId, id);
  if (row.status === "preparing") throw new AppError("卷子还没有准备好");
  await getDb()
    .update(practiceSessions)
    .set({
      startedAt: sql`now()`,
      deadlineAt: sql`now() + make_interval(mins => ${row.durationMin})`,
    })
    .where(
      and(
        eq(practiceSessions.id, id),
        eq(practiceSessions.status, "active"),
        sql`${practiceSessions.startedAt} is null`,
      ),
    );
  return getExam(userId, id);
}

export const draftInput = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.uuid(),
        answer: studentAnswer.nullable(),
        durationMs: z.number().int().min(0).max(86_400_000),
        flagged: z.boolean(),
      }),
    )
    .min(1)
    .max(100),
});

/** 保存考试中的作答。截止时间由数据库判断，过了宽限期就不再接受。 */
export async function saveDrafts(userId: string, id: string, input: z.infer<typeof draftInput>) {
  const row = await getExamRow(userId, id);
  const list = await getDb()
    .select({ id: questions.id, type: questions.type })
    .from(questions)
    .where(
      inArray(
        questions.id,
        row.items.flatMap((i) => i.questionId ?? []),
      ),
    );
  const drafts: Record<string, ExamDraft> = {};
  for (const { questionId, ...draft } of input.answers) {
    const q = list.find((x) => x.id === questionId);
    if (!q) throw notFound("题目");
    if (draft.answer && draft.answer.kind !== ANSWER_KIND[q.type]) {
      throw new AppError("作答格式和题型不符");
    }
    drafts[questionId] = draft;
  }
  // 只合并这次改动的题，两个页面同时作答时不会互相覆盖整张卷子
  const saved = await getDb()
    .update(practiceSessions)
    .set({ drafts: sql`${practiceSessions.drafts} || ${JSON.stringify(drafts)}::jsonb` })
    .where(
      and(
        eq(practiceSessions.id, id),
        eq(practiceSessions.status, "active"),
        isNotNull(practiceSessions.startedAt),
        sql`now() <= ${practiceSessions.deadlineAt} + make_interval(secs => ${GRACE_MS / 1000})`,
      ),
    )
    .returning({ id: practiceSessions.id });
  if (!saved.length) throw new AppError("考试已经结束，不能再作答", 409, "exam_over");
  return { ok: true };
}

export const examJobKey = (id: string) => `exam:${id}`;

/**
 * 交卷：把保存的作答转成正式作答记录，然后在后台批改。没有作答的题记 0 分。
 * 一题都没答的当作弃考，不产生作答记录，避免影响掌握度。
 */
export async function submitExam(userId: string, id: string) {
  await getExamRow(userId, id);
  const answered = await getDb().transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(practiceSessions)
      .where(eq(practiceSessions.id, id))
      .for("update");
    if (row.status === "submitted") return false;
    if (!row.startedAt) throw new AppError("考试还没有开始");
    const submittedAt = new Date(Math.min(Date.now(), row.deadlineAt!.getTime()));
    const ids = row.items.flatMap((i) => i.questionId ?? []);
    const some = ids.some((qid) => row.drafts[qid]?.answer);
    if (some) {
      const states = await tx
        .select({ id: questions.id, status: questions.verifyStatus })
        .from(questions)
        .where(inArray(questions.id, ids));
      const rows = row.items.flatMap((item) => {
        const q = states.find((x) => x.id === item.questionId);
        if (!q) return [];
        const draft = row.drafts[q.id];
        return [
          {
            userId,
            goalId: row.goalId,
            sessionId: id,
            questionId: q.id,
            answer: draft?.answer ?? { kind: "giveup" as const },
            status: "grading" as const,
            maxScore: item.score!,
            durationMs: draft?.durationMs ?? 0,
            voided: q.status === "voided",
            submittedAt,
          },
        ];
      });
      await tx.insert(attempts).values(rows).onConflictDoNothing();
    }
    await tx
      .update(practiceSessions)
      .set({ status: "submitted", submittedAt })
      .where(eq(practiceSessions.id, id));
    return some;
  });
  if (answered) await requestGrade(userId, id);
}

/** 批改、分析失分原因、写点评。已经完成的部分不会重做，失败后可以再次调用。 */
export async function requestGrade(userId: string, id: string) {
  const row = await getExamRow(userId, id);
  if (row.status !== "submitted") throw new AppError("还没有交卷");
  const job = await enqueueJob(userId, "exam_grade", { sessionId: id }, examJobKey(id));
  return { jobId: job.id };
}

/** 到时间还没交的卷子自动交卷。worker 定时调用，浏览器关着也会交。 */
export async function submitOverdue() {
  const rows = await getDb()
    .select({ id: practiceSessions.id, userId: practiceSessions.userId })
    .from(practiceSessions)
    .where(
      and(
        eq(practiceSessions.mode, "exam"),
        eq(practiceSessions.status, "active"),
        sql`${practiceSessions.deadlineAt} + make_interval(secs => ${GRACE_MS / 1000}) < now()`,
      ),
    );
  for (const r of rows) await submitExam(r.userId, r.id);
  return rows.length;
}

const GRADE_CONCURRENCY = 3;

export async function gradeExam({ userId, input, report }: JobContext<"exam_grade">) {
  const db = getDb();
  const id = input.sessionId;
  const todo = await db
    .select({ id: attempts.id })
    .from(attempts)
    .where(
      and(
        eq(attempts.sessionId, id),
        eq(attempts.voided, false),
        inArray(attempts.status, ["grading", "failed"]),
      ),
    );
  let done = 0;
  const errors: unknown[] = [];
  // 某题失败不影响其他题，全部试过之后再报错，重试时只批没批完的
  await mapLimit(todo, GRADE_CONCURRENCY, async ({ id: attemptId }) => {
    try {
      const { attempt, question } = await loadAttempt(userId, attemptId);
      const grade: Grade =
        attempt.answer.kind === "text"
          ? await gradeText(userId, question, attempt.answer.text)
          : await gradeObjective(userId, question, attempt.answer);
      await applyGrade(userId, attemptId, grade);
    } catch (e) {
      errors.push(e);
      await db.update(attempts).set({ status: "failed" }).where(eq(attempts.id, attemptId));
    }
    await report((++done / todo.length) * 0.7, `批改 ${done} / ${todo.length} 题`);
  });
  if (errors.length) throw errors[0];

  const unknown = await db
    .select({ id: mistakes.id })
    .from(mistakes)
    .innerJoin(attempts, eq(mistakes.attemptId, attempts.id))
    .where(and(eq(attempts.sessionId, id), sql`${mistakes.cause} is null`));
  await report(0.75, "分析失分原因");
  await mapLimit(unknown, GRADE_CONCURRENCY, async (m) => {
    try {
      await diagnoseMistake({ userId, input: { mistakeId: m.id } });
    } catch (e) {
      // 分析不出来时报告照常生成，这道题显示为「还没有分析」
      if (!(e instanceof AppError)) throw e;
    }
  });
  await report(0.9, "写点评");
  await writeExamSummary(userId, id);
}

/** 模考记录，新的在前。 */
export async function listExams(userId: string, goalId: string) {
  await submitOverdue();
  const rows = await getDb()
    .select()
    .from(practiceSessions)
    .where(
      and(
        eq(practiceSessions.goalId, goalId),
        eq(practiceSessions.userId, userId),
        eq(practiceSessions.mode, "exam"),
      ),
    )
    .orderBy(desc(practiceSessions.createdAt));
  const scores = rows.length
    ? await getDb()
        .select({
          sessionId: attempts.sessionId,
          count: sql<number>`count(*)::int`,
          graded: sql<number>`(count(*) filter (where ${attempts.status} = 'graded'))::int`,
          score: sql<number>`coalesce(sum(${attempts.score}), 0)::float`,
          max: sql<number>`coalesce(sum(${attempts.maxScore}), 0)::float`,
        })
        .from(attempts)
        .where(
          and(
            eq(attempts.voided, false),
            inArray(
              attempts.sessionId,
              rows.map((r) => r.id),
            ),
          ),
        )
        .groupBy(attempts.sessionId)
    : [];
  return rows.map((r) => {
    const s = scores.find((x) => x.sessionId === r.id);
    return {
      id: r.id,
      title: r.title,
      status: statusOf(r),
      createdAt: r.createdAt,
      submittedAt: r.submittedAt,
      count: r.items.length,
      /** 一题没答的没有成绩；还有题没批完时先不显示分数 */
      result: s ? { score: s.score, max: s.max, complete: s.graded === s.count } : null,
    };
  });
}

export type ExamListItem = Awaited<ReturnType<typeof listExams>>[number];
