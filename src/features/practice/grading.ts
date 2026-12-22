import { and, desc, eq } from "drizzle-orm";
import { consensus } from "@/core/consensus";
import { scaleRubric } from "@/core/exam";
import { multipleChoiceRate, roundScore } from "@/core/objective";
import { normalizeText } from "@/core/similarity";
import { getDb } from "@/db";
import { attempts, gradings, questions } from "@/db/schema";
import { enqueueJob } from "@/features/jobs/service";
import { afterGrade } from "@/features/progress/after-grade";
import { answersMatch } from "@/features/questions/match";
import type { QuestionRow } from "@/features/questions/service";
import { isSubjective } from "@/features/questions/types";
import { AppError, notFound } from "@/lib/errors";
import { LlmError } from "@/llm/errors";
import { runTask } from "@/llm/gateway";
import { gradeSubjective, LEVELS } from "@/llm/tasks/grade";
import type { JobContext } from "@/worker/types";
import type { GradingItem, StudentAnswer } from "./types";

export type Grade = {
  method: "code" | "model" | "user";
  score: number;
  items: GradingItem[];
  comment: string;
  confidence: number;
  appeal?: string;
};

const byCode = (score: number, items: GradingItem[] = []): Grade => ({
  method: "code",
  score: roundScore(score),
  items,
  comment: "",
  confidence: 1,
});

/** 客观题批改。只有填空题在代码判断不了时才会调用模型。 */
export async function gradeObjective(
  userId: string,
  q: QuestionRow,
  a: StudentAnswer,
): Promise<Grade> {
  if (a.kind === "giveup") return byCode(0);
  const { answer, maxScore } = q;
  if (answer.kind === "choice" && a.kind === "choice") {
    return byCode(maxScore * multipleChoiceRate(answer.keys, a.keys));
  }
  if (answer.kind === "judge" && a.kind === "judge") {
    return byCode(a.value === answer.value ? maxScore : 0);
  }
  if (answer.kind === "fill" && a.kind === "fill") {
    const each = maxScore / answer.blanks.length;
    const items: GradingItem[] = [];
    let method: Grade["method"] = "code";
    let confidence = 1;
    for (const [i, expected] of answer.blanks.entries()) {
      const actual = a.blanks[i] ?? "";
      let equal = false;
      let reason = "";
      try {
        const r = await answersMatch(userId, q.stem, expected, actual);
        equal = r.equal;
        if (r.method === "model") {
          method = "model";
          confidence = Math.min(confidence, 0.8);
        }
      } catch (e) {
        if (!(e instanceof LlmError)) throw e;
        // 预算用完或模型不可用时不能卡住做题
        reason = "写法和标准答案不同，暂时无法自动判断，请自行核对";
        confidence = 0;
      }
      items.push({
        point: `第 ${i + 1} 空：${expected[0]}`,
        score: equal ? roundScore(each) : 0,
        maxScore: roundScore(each),
        reason,
        quote: actual,
      });
    }
    const right = items.filter((x) => x.score > 0).length;
    return { method, score: roundScore(each * right), items, comment: "", confidence };
  }
  throw new AppError("作答格式和题型不符");
}

const GRADE_RUNS = 3;
/** 几次批改意见不一致时的把握度，低于 LOW_CONFIDENCE，页面会提示核对 */
const DISAGREED = 0.6;

/** 独立批改几次，逐项取中间结果。个别请求失败时用其余的结果。 */
export async function gradeByRubric(
  userId: string,
  input: Parameters<typeof gradeSubjective.prompt>[0],
) {
  const settled = await Promise.allSettled(
    Array.from({ length: GRADE_RUNS }, () => runTask(userId, gradeSubjective, input)),
  );
  const runs = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  if (!runs.length) throw (settled[0] as PromiseRejectedResult).reason;
  const { items, agreed } = consensus(
    runs.map((r) => r.items),
    input.rubric.map((r) => r.id),
    (x) => LEVELS[x.level],
  );
  const score = (r: (typeof runs)[number]) =>
    input.rubric.reduce(
      (s, x) => s + x.score * LEVELS[r.items.find((i) => i.id === x.id)?.level ?? "none"],
      0,
    );
  const total = input.rubric.reduce(
    (s, x) => s + x.score * LEVELS[items.get(x.id)?.level ?? "none"],
    0,
  );
  // 评语用总分最接近最终结果的那次，避免评语和得分对不上
  const closest = runs.reduce((a, b) =>
    Math.abs(score(b) - total) < Math.abs(score(a) - total) ? b : a,
  );
  const confidence = Math.min(...runs.map((r) => r.confidence), agreed ? 1 : DISAGREED);
  return { items, total: roundScore(total), comment: closest.comment, confidence };
}

/** 主观题批改：模型按评分点判断，分数由代码换算和相加。 */
export async function gradeText(
  userId: string,
  q: QuestionRow,
  text: string,
  appeal = "",
): Promise<Grade> {
  const empty = (reason: string): GradingItem[] =>
    q.rubric.map((r) => ({ point: r.point, score: 0, maxScore: r.score, reason, quote: "" }));
  if (!text.trim()) return { ...byCode(0, empty("没有作答")), comment: "没有作答。" };

  const r = await gradeByRubric(userId, {
    type: q.type,
    stem: q.stem,
    steps: q.steps,
    final: q.answer.kind === "text" ? q.answer.final : "",
    rubric: q.rubric,
    answer: text,
    appeal,
  });
  const source = normalizeText(text);
  let { confidence } = r;
  const items = q.rubric.map((rubric): GradingItem => {
    const item = r.items.get(rubric.id);
    if (!item) {
      confidence = Math.min(confidence, 0.3);
      return {
        point: rubric.point,
        score: 0,
        maxScore: rubric.score,
        reason: "模型没有给出这一项的结果",
        quote: "",
      };
    }
    const score = roundScore(rubric.score * LEVELS[item.level]);
    const quote = normalizeText(item.quote);
    // 给了分却拿不出作答里的原文，说明依据不可靠
    if (score > 0 && (!quote || !source.includes(quote))) confidence = Math.min(confidence, 0.5);
    return {
      point: rubric.point,
      score,
      maxScore: rubric.score,
      reason: item.reason,
      quote: source.includes(quote) ? item.quote : "",
    };
  });
  return {
    method: "model",
    score: roundScore(items.reduce((s, i) => s + i.score, 0)),
    items,
    comment: r.comment,
    confidence,
    appeal: appeal || undefined,
  };
}

/** 保存批改结果。所有批改（含重批和手动改分）都经过这里。 */
export async function applyGrade(userId: string, attemptId: string, grade: Grade) {
  await getDb().transaction(async (tx) => {
    await tx.insert(gradings).values({ userId, attemptId, ...grade });
    await tx
      .update(attempts)
      .set({ score: grade.score, status: "graded" })
      .where(eq(attempts.id, attemptId));
  });
  await afterGrade(userId, attemptId);
}

/** 模考按蓝图的分值批改，评分点等比换算。 */
export const withScore = (q: QuestionRow, maxScore: number): QuestionRow =>
  q.maxScore === maxScore ? q : { ...q, maxScore, rubric: scaleRubric(q.rubric, maxScore) };

export async function loadAttempt(userId: string, id: string) {
  const [row] = await getDb()
    .select({ attempt: attempts, question: questions })
    .from(attempts)
    .innerJoin(questions, eq(attempts.questionId, questions.id))
    .where(and(eq(attempts.id, id), eq(attempts.userId, userId)));
  if (!row) throw notFound("作答记录");
  return { ...row, question: withScore(row.question, row.attempt.maxScore) };
}

export const gradeJobKey = (attemptId: string) => `grade:${attemptId}`;

export async function requestGrading(userId: string, attemptId: string, appeal = "") {
  const job = await enqueueJob(
    userId,
    "grade_attempt",
    { attemptId, appeal },
    gradeJobKey(attemptId),
  );
  return job.id;
}

export async function gradeAttemptJob({ userId, input, report }: JobContext<"grade_attempt">) {
  const { attempt, question } = await loadAttempt(userId, input.attemptId);
  if (attempt.answer.kind !== "text") throw new AppError("这道题不需要模型批改");
  await report(0.2, "按评分点批改");
  try {
    const grade = await gradeText(userId, question, attempt.answer.text, input.appeal);
    await applyGrade(userId, attempt.id, grade);
  } catch (e) {
    // 申诉重批失败时保留原来的分数
    if (attempt.score === null) {
      await getDb().update(attempts).set({ status: "failed" }).where(eq(attempts.id, attempt.id));
    }
    throw e;
  }
}

/** 申诉重批，或在首次批改失败后重试。 */
export async function regrade(userId: string, attemptId: string, appeal: string) {
  const { attempt, question } = await loadAttempt(userId, attemptId);
  if (!isSubjective(question.type) || attempt.answer.kind !== "text") {
    throw new AppError("只有解答题和写作题可以重新批改，客观题请直接改分或举报题目");
  }
  return { jobId: await requestGrading(userId, attemptId, appeal) };
}

export async function overrideScore(userId: string, attemptId: string, score: number) {
  const { attempt } = await loadAttempt(userId, attemptId);
  if (score > attempt.maxScore) throw new AppError(`不能超过满分 ${attempt.maxScore} 分`);
  const [last] = await getDb()
    .select({ items: gradings.items, comment: gradings.comment })
    .from(gradings)
    .where(eq(gradings.attemptId, attemptId))
    .orderBy(desc(gradings.createdAt))
    .limit(1);
  await applyGrade(userId, attemptId, {
    method: "user",
    score: roundScore(score),
    items: last?.items ?? [],
    comment: last?.comment ?? "",
    confidence: 1,
  });
}
