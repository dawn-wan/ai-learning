import { and, asc, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  attempts,
  gradings,
  mistakes,
  practiceSessions,
  questionReports,
  questions,
} from "@/db/schema";
import { getGoal } from "@/features/goals/service";
import { enqueueJob, findActiveJob } from "@/features/jobs/service";
import { getLesson } from "@/features/lessons/service";
import { diagnoseJobKey } from "@/features/mistakes/sync";
import { advancePlacement, warmupPlacement } from "@/features/placement/service";
import { unusedVariants, variantRequest } from "@/features/mistakes/service";
import { assertPoints, generateQuestions } from "@/features/questions/pipeline";
import type { QuestionRow } from "@/features/questions/service";
import { BLANK, isSubjective, QUESTION_TYPE_KEYS } from "@/features/questions/types";
import { AppError, notFound } from "@/lib/errors";
import type { JobContext } from "@/worker/types";
import { applyGrade, gradeJobKey, gradeObjective, requestGrading, withScore } from "./grading";
import { pickFromBank, planSlots } from "./select";
import { HINT_ANSWER, type SessionItem, type SessionMode, type StudentAnswer } from "./types";

const QUIZ_SIZE = 4;

export const sessionJobKey = (id: string) => `session:${id}`;

/** 创建一次练习。题库不够的位置由后台任务补题。 */
export async function createSession(
  userId: string,
  input: {
    goalId: string;
    lessonId?: string;
    mode: SessionMode;
    title: string;
    items: SessionItem[];
  },
) {
  const ready = input.items.every((i) => i.questionId);
  const [row] = await getDb()
    .insert(practiceSessions)
    .values({ userId, ...input, status: ready ? "active" : "preparing" })
    .returning({ id: practiceSessions.id });
  if (!ready) {
    await enqueueJob(userId, "session_prepare", { sessionId: row.id }, sessionJobKey(row.id));
  }
  return { id: row.id };
}

export const practiceInput = z.object({
  goalId: z.uuid(),
  kpIds: z.array(z.uuid()).min(1, "请至少选择一个知识点").max(30, "一次最多选 30 个知识点"),
  count: z.number().int().min(1, "至少 1 题").max(30, "一次最多 30 题"),
  difficulty: z.number().int().min(1).max(5),
  types: z.array(z.enum(QUESTION_TYPE_KEYS)).max(6).default([]),
});

export async function startPractice(userId: string, input: z.infer<typeof practiceInput>) {
  const goal = await getGoal(userId, input.goalId);
  await assertPoints(userId, goal.syllabusId, input.kpIds);
  const items = await pickFromBank(userId, planSlots(input.kpIds, input.count, input));
  return createSession(userId, {
    goalId: goal.id,
    mode: "practice",
    title: `专项练习 · ${input.count} 题`,
    items,
  });
}

const STAGE_QUESTIONS = 10;

/** 阶段小测：从最近学过的知识点里各出一题。 */
export async function startStageQuiz(userId: string, goalId: string, kpIds: string[]) {
  const goal = await getGoal(userId, goalId);
  await assertPoints(userId, goal.syllabusId, kpIds);
  return createSession(userId, {
    goalId,
    mode: "stage",
    title: "阶段小测",
    items: await pickFromBank(userId, planSlots(kpIds, STAGE_QUESTIONS, { difficulty: 3 })),
  });
}

/** 课后小测：有没做完的就继续，否则新建一份。 */
export async function startQuiz(userId: string, lessonId: string) {
  const lesson = await getLesson(userId, lessonId);
  const [open] = await getDb()
    .select({ id: practiceSessions.id })
    .from(practiceSessions)
    .where(
      and(
        eq(practiceSessions.lessonId, lessonId),
        inArray(practiceSessions.status, ["preparing", "active"]),
      ),
    )
    .limit(1);
  if (open) return open;
  const slots = planSlots(
    lesson.kps.map((k) => k.id),
    Math.max(QUIZ_SIZE, lesson.kps.length),
    { difficulty: 2, types: ["single", "fill", "judge"] },
  );
  return createSession(userId, {
    goalId: lesson.goalId,
    lessonId,
    mode: "quiz",
    title: `${lesson.title} · 小测`,
    items: await pickFromBank(userId, slots),
  });
}

/** 打开课程时提前准备第一份小测，学完就能直接做。 */
export async function prefetchQuiz(userId: string, lessonId: string) {
  if (!(await listQuizzes(lessonId)).length) await startQuiz(userId, lessonId);
}

const slotKey = (i: SessionItem) => [i.kpId, i.type, i.difficulty, i.mistakeId, i.level].join("/");

/** 给空缺的位置出题。相同要求的合并成一批。 */
export async function prepareSession({ userId, input, report }: JobContext<"session_prepare">) {
  const db = getDb();
  const session = await getSessionRow(userId, input.sessionId);
  if (session.status !== "preparing") return;
  const goal = await getGoal(userId, session.goalId);
  // 重试时，上次已经生成的题直接从题库取
  let items = await pickFromBank(userId, session.items);
  const missing = Map.groupBy(
    items.filter((i) => !i.questionId),
    slotKey,
  );
  if (session.mode === "placement" && session.items.length === 1) {
    await warmupPlacement(userId, goal.spec, goal.syllabusId, report);
    items = await pickFromBank(userId, items, { anyType: true });
    items.filter((i) => i.questionId).forEach((i) => missing.delete(slotKey(i)));
  }
  let done = 0;
  for (const group of missing.values()) {
    const { kpId, type, difficulty, mistakeId, level } = group[0];
    await report(done / missing.size, `出题 ${done + 1} / ${missing.size}`);
    const req = { kpId, type, difficulty, count: group.length };
    if (mistakeId && level) {
      const variant = await variantRequest(userId, mistakeId, level);
      const ready = await unusedVariants(variant.questionId, level);
      const ids =
        ready.length >= group.length
          ? ready
          : await generateQuestions(userId, goal.spec, { ...req, variant });
      group.forEach((item, n) => (item.questionId = ids[n] ?? null));
    } else {
      await generateQuestions(userId, goal.spec, req);
    }
    done++;
  }
  items = await pickFromBank(userId, items);
  if (items.some((i) => !i.questionId)) {
    // 没有全部通过校验：用做过的题补上，仍不够就减少题数
    items = (await pickFromBank(userId, items, { reuse: true })).filter((i) => i.questionId);
  }
  if (!items.length) {
    throw new AppError("生成的题都没有通过校验，可以换一个更强的模型后重试");
  }
  await db
    .update(practiceSessions)
    .set({ items, status: "active" })
    .where(and(eq(practiceSessions.id, session.id), eq(practiceSessions.status, "preparing")));
}

/** 模考没交卷之前只能在考试页打开，否则会看到提示和答案。 */
export async function openExamId(userId: string, id: string): Promise<string | null> {
  const s = await getSessionRow(userId, id);
  return s.mode === "exam" && s.status !== "submitted" ? s.id : null;
}

async function getSessionRow(userId: string, id: string) {
  const [row] = await getDb()
    .select()
    .from(practiceSessions)
    .where(and(eq(practiceSessions.id, id), eq(practiceSessions.userId, userId)));
  if (!row) throw notFound("练习");
  return row;
}

export type PracticeSession = Awaited<ReturnType<typeof getSession>>;
export type PracticeQuestion = PracticeSession["questions"][number];

/** 提交前只给题面，答案、解析和选项错因都不能出现在这里。 */
export const publicQuestion = (q: QuestionRow) => ({
  id: q.id,
  type: q.type,
  stem: q.stem,
  options: q.options.map(({ key, text }) => ({ key, text })),
  blankCount: q.type === "fill" ? (q.stem.match(BLANK)?.length ?? 0) : 0,
  maxScore: q.maxScore,
  difficulty: q.difficulty,
  estSeconds: q.estSeconds,
  verifyStatus: q.verifyStatus,
});

/** 练习的完整状态，供做题页和结果页使用。已提交的题附带批改和解析。 */
export async function getSession(userId: string, id: string) {
  const db = getDb();
  const session = await getSessionRow(userId, id);
  if (session.mode === "exam" && session.status !== "submitted") {
    throw new AppError("还没有交卷，请回到考试页面", 409);
  }
  const ids = session.items.flatMap((i) => i.questionId ?? []);
  const [rows, done] = ids.length
    ? await Promise.all([
        db.select().from(questions).where(inArray(questions.id, ids)),
        db.select().from(attempts).where(eq(attempts.sessionId, id)),
      ])
    : [[], []];
  const [wrong, grades, reports] = await Promise.all([
    done.length
      ? db
          .select()
          .from(mistakes)
          .where(
            inArray(
              mistakes.attemptId,
              done.map((a) => a.id),
            ),
          )
      : [],
    done.length
      ? db
          .select()
          .from(gradings)
          .where(
            inArray(
              gradings.attemptId,
              done.map((a) => a.id),
            ),
          )
          .orderBy(asc(gradings.createdAt))
      : [],
    ids.length
      ? db
          .select()
          .from(questionReports)
          .where(inArray(questionReports.questionId, ids))
          .orderBy(asc(questionReports.createdAt))
      : [],
  ]);
  const list = await Promise.all(
    ids
      .flatMap((qid) => {
        const q = rows.find((r) => r.id === qid);
        const score = session.items.find((i) => i.questionId === qid)?.score;
        return q ? [score ? withScore(q, score) : q] : [];
      })
      .map(async (q) => {
        const attempt = done.find((a) => a.questionId === q.id);
        const level = attempt?.hintLevel ?? session.hints[q.id] ?? 0;
        const history = grades.filter((g) => g.attemptId === attempt?.id);
        const grading = history.at(-1);
        const mistake = wrong.find((m) => m.attemptId === attempt?.id);
        const report = reports.filter((r) => r.questionId === q.id).at(-1);
        return {
          ...publicQuestion(q),
          hintLevel: level,
          hints: q.hints.slice(0, level),
          report: report ? { status: report.status, resolution: report.resolution } : null,
          result: attempt
            ? {
                attemptId: attempt.id,
                answer: attempt.answer,
                status: attempt.status,
                score: attempt.score,
                voided: attempt.voided,
                durationMs: attempt.durationMs,
                jobId: await findActiveJob(userId, gradeJobKey(attempt.id)),
                grading: grading
                  ? {
                      method: grading.method,
                      items: grading.items,
                      comment: grading.comment,
                      confidence: grading.confidence,
                      revisions: history.length,
                    }
                  : null,
                mistake: mistake
                  ? {
                      id: mistake.id,
                      cause: mistake.cause,
                      causeSource: mistake.causeSource,
                      analysis: mistake.analysis,
                      manual: mistake.manual,
                      jobId:
                        mistake.cause || mistake.manual
                          ? null
                          : await findActiveJob(userId, diagnoseJobKey(mistake.id)),
                    }
                  : null,
                solution: {
                  options: q.options,
                  answer: q.answer,
                  steps: q.steps,
                  rubric: q.rubric,
                  refs: q.refs,
                },
              }
            : null,
        };
      }),
  );
  return {
    id: session.id,
    goalId: session.goalId,
    lessonId: session.lessonId,
    mode: session.mode,
    title: session.title,
    status: session.status,
    jobId: session.status === "preparing" ? await latestSessionJob(userId, id) : null,
    questions: list,
  };
}

/** 失败的任务也要返回，页面上才能重试。 */
export async function latestSessionJob(userId: string, sessionId: string) {
  const { rows } = await getDb().execute<{ id: string }>(sql`
    select id from generation_jobs
    where user_id = ${userId} and dedupe_key = ${sessionJobKey(sessionId)}
    order by created_at desc limit 1`);
  return rows[0]?.id ?? null;
}

export const studentAnswer = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("choice"),
    keys: z.array(z.string().max(2)).min(1, "请选择答案").max(8),
  }),
  z.object({ kind: z.literal("judge"), value: z.boolean() }),
  z.object({ kind: z.literal("fill"), blanks: z.array(z.string().max(500)).max(20) }),
  z.object({ kind: z.literal("text"), text: z.string().trim().min(1, "请填写作答").max(20_000) }),
  z.object({ kind: z.literal("giveup") }),
]);

export const answerInput = z.object({
  questionId: z.uuid(),
  answer: studentAnswer,
  durationMs: z.number().int().min(0).max(86_400_000),
});

export const ANSWER_KIND: Record<QuestionRow["type"], StudentAnswer["kind"]> = {
  single: "choice",
  multiple: "choice",
  judge: "judge",
  fill: "fill",
  solve: "text",
  writing: "text",
};

async function openQuestion(userId: string, sessionId: string, questionId: string) {
  const session = await getSessionRow(userId, sessionId);
  if (session.mode === "exam") throw new AppError("模考中不能使用这个功能", 409);
  if (!session.items.some((i) => i.questionId === questionId)) throw notFound("题目");
  if (session.status !== "active") throw new AppError("这次练习已经结束", 409);
  const [question] = await getDb().select().from(questions).where(eq(questions.id, questionId));
  return { session, question };
}

/** 提交一题。重复提交不会产生第二条记录。 */
export async function submitAnswer(
  userId: string,
  sessionId: string,
  input: z.infer<typeof answerInput>,
) {
  const db = getDb();
  const { session, question } = await openQuestion(userId, sessionId, input.questionId);
  const { answer } = input;
  if (answer.kind !== "giveup" && answer.kind !== ANSWER_KIND[question.type]) {
    throw new AppError("作答格式和题型不符");
  }
  // 批改可能要问模型，已经交过的题不再批改
  const done = and(eq(attempts.sessionId, sessionId), eq(attempts.questionId, question.id));
  if (await db.$count(attempts, done)) return;
  const byModel = isSubjective(question.type) && answer.kind === "text";
  // 先批改再写入：填空可能要问模型，失败时不留下半条记录
  const grade = byModel ? null : await gradeObjective(userId, question, answer);
  const [row] = await db
    .insert(attempts)
    .values({
      userId,
      goalId: session.goalId,
      sessionId,
      questionId: question.id,
      answer,
      status: "grading",
      maxScore: question.maxScore,
      hintLevel: answer.kind === "giveup" ? HINT_ANSWER : (session.hints[question.id] ?? 0),
      durationMs: input.durationMs,
    })
    .onConflictDoNothing()
    .returning({ id: attempts.id });
  if (!row) return;
  if (grade) await applyGrade(userId, row.id, grade);
  else await requestGrading(userId, row.id);
  if (session.mode === "placement") await advancePlacement(userId, session.id);
}

/** 看下一级提示。第三级是看答案，走放弃作答。 */
export async function nextHint(userId: string, sessionId: string, questionId: string) {
  const { session, question } = await openQuestion(userId, sessionId, questionId);
  if (session.mode === "placement") throw new AppError("摸底测试不提供提示");
  const level = Math.min(question.hints.length, (session.hints[questionId] ?? 0) + 1);
  await getDb()
    .update(practiceSessions)
    .set({
      hints: sql`${practiceSessions.hints} || ${JSON.stringify({ [questionId]: level })}::jsonb`,
    })
    .where(eq(practiceSessions.id, sessionId));
}

export async function finishSession(userId: string, id: string) {
  const session = await getSessionRow(userId, id);
  if (session.mode === "exam") throw new AppError("请在考试页面交卷", 409);
  // 摸底可以随时结束，不必等下一题
  if (session.status === "preparing" && session.mode !== "placement") {
    throw new AppError("题目还没有准备好");
  }
  await getDb()
    .update(practiceSessions)
    .set({ status: "submitted", submittedAt: session.submittedAt ?? new Date() })
    .where(eq(practiceSessions.id, id));
}

export const listQuizzes = (lessonId: string) =>
  summarize(eq(practiceSessions.lessonId, lessonId), 10);

/** 模考另有记录页，不在这里列出。 */
export const listSessions = (goalId: string, limit = 20) =>
  summarize(and(eq(practiceSessions.goalId, goalId), ne(practiceSessions.mode, "exam"))!, limit);

async function summarize(where: SQL, limit: number) {
  const db = getDb();
  const rows = await db
    .select()
    .from(practiceSessions)
    .where(where)
    .orderBy(desc(practiceSessions.createdAt))
    .limit(limit);
  if (!rows.length) return [];
  const scores = await db
    .select({
      sessionId: attempts.sessionId,
      answered: sql<number>`count(*)::int`,
      score: sql<number>`coalesce(sum(${attempts.score}) filter (where not ${attempts.voided}), 0)::float`,
      total: sql<number>`coalesce(sum(${attempts.maxScore}) filter (where not ${attempts.voided}), 0)::float`,
    })
    .from(attempts)
    .where(
      inArray(
        attempts.sessionId,
        rows.map((r) => r.id),
      ),
    )
    .groupBy(attempts.sessionId);
  return rows.map((r) => {
    const s = scores.find((x) => x.sessionId === r.id);
    return {
      id: r.id,
      lessonId: r.lessonId,
      mode: r.mode,
      title: r.title,
      status: r.status,
      createdAt: r.createdAt,
      count: r.items.length,
      answered: s?.answered ?? 0,
      score: s?.score ?? 0,
      total: s?.total ?? 0,
    };
  });
}
