import { and, eq } from "drizzle-orm";
import { CAUSES, type Cause } from "@/core/causes";
import { examBreakdown, MIN_MOCKS, predictScore, suggestedMs } from "@/core/exam";
import { unknownNumbers } from "@/core/number-check";
import { getDb } from "@/db";
import {
  attempts,
  examReports,
  mistakes,
  practiceSessions,
  questionKps,
  questions,
} from "@/db/schema";
import { getGoal } from "@/features/goals/service";
import { pointPriorities } from "@/features/progress/priority";
import { loadMastery } from "@/features/progress/queries";
import { QUESTION_TYPES } from "@/features/questions/types";
import { loadSyllabus } from "@/features/syllabus/service";
import { AppError, notFound } from "@/lib/errors";
import { runTask } from "@/llm/gateway";
import { examSummary } from "@/llm/tasks/exam";
import type { ExamListItem } from "./service";

const TOP_POINTS = 5;
const percent = (score: number, max: number) => (max ? Math.round((score / max) * 100) : 0);
const minutes = (ms: number) => Math.round(ms / 60_000);

/**
 * 考试报告。数字每次都从作答记录算出，申诉改分、作废题目之后自动更新；
 * 只有点评是保存下来的。
 */
export async function loadReport(userId: string, sessionId: string) {
  const db = getDb();
  const [session] = await db
    .select()
    .from(practiceSessions)
    .where(
      and(
        eq(practiceSessions.id, sessionId),
        eq(practiceSessions.userId, userId),
        eq(practiceSessions.mode, "exam"),
      ),
    );
  if (!session) throw notFound("模考");
  if (session.status !== "submitted") throw new AppError("还没有交卷", 409);
  const goal = await getGoal(userId, session.goalId);
  const [{ modules, points, edges }, mastery, rows, [summary]] = await Promise.all([
    loadSyllabus(goal.syllabusId),
    loadMastery(goal.id),
    db
      .select({
        attempt: attempts,
        type: questions.type,
        kpId: questionKps.kpId,
        mistake: mistakes,
      })
      .from(attempts)
      .innerJoin(questions, eq(attempts.questionId, questions.id))
      .innerJoin(
        questionKps,
        and(eq(questionKps.questionId, questions.id), eq(questionKps.isPrimary, true)),
      )
      .leftJoin(mistakes, eq(mistakes.attemptId, attempts.id))
      .where(eq(attempts.sessionId, sessionId)),
    db.select().from(examReports).where(eq(examReports.sessionId, sessionId)),
  ]);
  const pointOf = new Map(points.map((p) => [p.id, p]));
  const total = session.items.reduce((s, i) => s + (i.score ?? 0), 0);
  const list = session.items.flatMap((item, index) => {
    const row = rows.find((r) => r.attempt.questionId === item.questionId);
    if (!row) return [];
    const { attempt, mistake } = row;
    return [
      {
        number: index + 1,
        questionId: attempt.questionId,
        section: item.section!,
        type: QUESTION_TYPES[row.type],
        // 图谱改动后知识点可能已经不在
        moduleId: pointOf.get(row.kpId)?.parentId ?? "",
        kpId: mistake?.kpId ?? row.kpId,
        score: attempt.status === "graded" ? attempt.score : null,
        maxScore: attempt.maxScore,
        voided: attempt.voided,
        answered: attempt.answer.kind !== "giveup",
        durationMs: attempt.durationMs,
        suggestedMs: suggestedMs(attempt.maxScore, total, session.durationMin!),
        cause: mistake?.cause ?? null,
      },
    ];
  });
  const b = examBreakdown(list);
  const priority = pointPriorities(points, edges, mastery);
  const named = <T extends { score: number; max: number }>(x: T) => ({
    ...x,
    rate: percent(x.score, x.max),
  });
  return {
    id: session.id,
    goalId: goal.id,
    goalTitle: goal.title,
    title: session.title,
    submittedAt: session.submittedAt!,
    durationMin: session.durationMin!,
    /** 一题没答，不计成绩 */
    abandoned: !rows.length,
    ...b,
    lost: Math.round((b.max - b.score) * 100) / 100,
    rate: percent(b.score, b.max),
    usedMin: minutes(b.usedMs),
    unanswered: list.filter((r) => !r.answered && !r.voided).length,
    questions: list,
    sections: b.sections.map((s) => ({ ...named(s), name: s.key })),
    modules: b.modules.map((m) => ({
      ...named(m),
      name: modules.find((x) => x.id === m.key)?.name ?? "其他",
    })),
    causes: b.causes.map((c) => ({
      ...c,
      label: c.key === "none" ? "还没有分析" : CAUSES[c.key as Cause],
    })),
    /** 这次丢分最多的知识点；丢分相同时按提分空间排 */
    weak: b.points
      .filter((p) => pointOf.has(p.key))
      .sort((x, y) => y.lost - x.lost || priority.get(y.key)! - priority.get(x.key)!)
      .slice(0, TOP_POINTS)
      .map((p) => ({ id: p.key, name: pointOf.get(p.key)!.name, lost: p.lost })),
    summary: summary
      ? {
          overview: summary.overview,
          suggestions: summary.suggestions,
          source: summary.source,
          /** 写点评之后又改过分 */
          outdated: summary.score !== b.score || summary.maxScore !== b.max,
        }
      : null,
  };
}

export type ExamReport = Awaited<ReturnType<typeof loadReport>>;

/** 给模型看的考试统计。点评里的数字只能来自这里。 */
export function reportText(r: ExamReport): string {
  const over = r.questions
    .filter((q) => !q.voided && q.durationMs > q.suggestedMs * 1.5 && q.durationMs > 120_000)
    .map(
      (q) =>
        `第 ${q.number} 题（${q.type}）用了 ${minutes(q.durationMs)} 分钟，按分值参考 ${Math.max(1, minutes(q.suggestedMs))} 分钟`,
    );
  return [
    `总分 ${r.score} / ${r.max}，得分率 ${r.rate}%`,
    `考试时长 ${r.durationMin} 分钟，答题用时 ${r.usedMin} 分钟，没有作答 ${r.unanswered} 题`,
    ...r.sections.map((s) => `${s.name}：${s.score} / ${s.max} 分，得分率 ${s.rate}%`),
    ...r.modules.map((m) => `模块「${m.name}」：${m.score} / ${m.max} 分，得分率 ${m.rate}%`),
    r.causes.length
      ? `丢分原因：${r.causes.map((c) => `${c.label} ${c.lost} 分`).join("，")}`
      : "没有丢分",
    ...r.weak.map((w, i) => `最值得补的第 ${i + 1} 个知识点：${w.name}，丢了 ${w.lost} 分`),
    over.length ? `用时明显偏长：${over.slice(0, 3).join("；")}` : "没有用时明显偏长的题",
  ].join("\n");
}

/** 不用模型的点评。 */
export function plainExamSummary(r: ExamReport) {
  const [cause] = r.causes.filter((c) => c.key !== "none");
  const [low] = r.modules;
  return {
    overview: [
      `这次得了 ${r.score} / ${r.max} 分，得分率 ${r.rate}%。`,
      low && low.rate < 100 && `得分率最低的是「${low.name}」，${low.rate}%。`,
      cause && `丢分最多的原因是「${cause.label}」，${cause.lost} 分。`,
      r.unanswered > 0 && `有 ${r.unanswered} 题没有作答。`,
    ]
      .filter(Boolean)
      .join(""),
    suggestions: [
      r.weak.length > 0 &&
        `先补${r.weak
          .slice(0, 3)
          .map((w) => `「${w.name}」`)
          .join("、")}。`,
      r.unanswered > 0 && "留出时间把每道题都写上，会做的步骤也能得分。",
      !r.weak.length && "这次没有丢分，可以把蓝图的难度调高一些。",
    ].filter((x) => x !== false),
  };
}

/** 写点评并保存。模型写错数字或不可用时，改用统计直接生成的文字。 */
export async function writeExamSummary(userId: string, sessionId: string) {
  const report = await loadReport(userId, sessionId);
  if (report.abandoned) return;
  const facts = reportText(report);
  const known = `${report.goalTitle}\n${facts}`;
  let text = { ...plainExamSummary(report), source: "stats" as "stats" | "model" };
  for (let i = 0; i < 2; i++) {
    try {
      const r = await runTask(userId, examSummary, { goal: report.goalTitle, stats: facts });
      if (unknownNumbers([r.overview, ...r.suggestions].join("\n"), known).length) continue;
      text = { ...r, source: "model" };
      break;
    } catch (e) {
      // 点评写不出来不影响成绩
      if (!(e instanceof AppError)) throw e;
      break;
    }
  }
  const value = { ...text, score: report.score, maxScore: report.max };
  await getDb()
    .insert(examReports)
    .values({ userId, sessionId, ...value })
    .onConflictDoUpdate({ target: examReports.sessionId, set: value });
}

/** 满分不到目标满分的这个比例，说明不是完整的卷子，不用来预测 */
const FULL_ENOUGH = 0.6;

/** 预测分：只用满分足够、已经批改完的模考。 */
export function predictFrom(exams: ExamListItem[], fullScore: number | null) {
  if (!fullScore) return null;
  const minMax = Math.round(fullScore * FULL_ENOUGH);
  const rates = exams
    .filter((e) => e.result?.complete && e.result.max >= minMax)
    .sort((a, b) => a.submittedAt!.getTime() - b.submittedAt!.getTime())
    .map((e) => e.result!.score / e.result!.max);
  return {
    range: predictScore(rates, fullScore),
    count: rates.length,
    needed: Math.max(0, MIN_MOCKS - rates.length),
    minMax,
    fullScore,
  };
}
