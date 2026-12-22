import { and, desc, eq, sql } from "drizzle-orm";
import { unknownNumbers } from "@/core/number-check";
import { getDb } from "@/db";
import { generationJobs } from "@/db/schema";
import { getGoal } from "@/features/goals/service";
import { enqueueJob, findActiveJob } from "@/features/jobs/service";
import { AppError } from "@/lib/errors";
import { runTask } from "@/llm/gateway";
import { reportSummary } from "@/llm/tasks/report";
import type { JobContext } from "@/worker/types";
import { loadStats, statsText, type Range, type Stats } from "./stats";

export type Summary = {
  overview: string;
  suggestions: string[];
  /** stats：模型写的内容没有通过核对，改用按统计直接生成的文字 */
  source: "model" | "stats";
  date: string;
};

const summaryKey = (goalId: string, days: Range) => `summary:${goalId}:${days}`;

export async function requestSummary(userId: string, goalId: string, days: Range) {
  const stats = await loadStats(userId, goalId, days);
  if (!stats.current.answered) throw new AppError("这段时间还没有作答，先做几道题再来");
  const job = await enqueueJob(
    userId,
    "report_summary",
    { goalId, days },
    summaryKey(goalId, days),
  );
  return { jobId: job.id };
}

/** 不用模型的总结：把统计结果直接写成句子。 */
export function plainSummary(s: Stats): Pick<Summary, "overview" | "suggestions"> {
  const [cause] = s.causes.filter((c) => c.key !== "none");
  return {
    overview: [
      `最近 ${s.days} 天作答 ${s.current.answered} 题，得分率 ${s.current.rate}%，做错 ${s.current.wrong} 题。`,
      cause && `最多的错因是「${cause.label}」，有 ${cause.count} 道。`,
      s.openMistakes > 0 && `还有 ${s.openMistakes} 道错题没有攻克。`,
    ]
      .filter(Boolean)
      .join(""),
    suggestions: [
      s.weak.length > 0 &&
        `先补${s.weak
          .slice(0, 3)
          .map((w) => `「${w.name}」`)
          .join("、")}，这几项提分空间最大。`,
      s.openMistakes > 0 && "按每日计划把没攻克的错题练完。",
      !s.weak.length && !s.openMistakes && "目前没有明显的薄弱点，继续学习新内容。",
    ].filter((x) => x !== false),
  };
}

export async function writeSummary({ userId, input }: JobContext<"report_summary">) {
  const goal = await getGoal(userId, input.goalId);
  const stats = await loadStats(userId, goal.id, input.days);
  const facts = statsText(stats);
  const base = { date: stats.today };
  // 数字对不上就重写一次，仍然不对则不用模型的内容
  for (let i = 0; i < 2; i++) {
    const r = await runTask(userId, reportSummary, { goal: goal.title, stats: facts });
    const known = `${goal.title}\n${facts}`;
    if (!unknownNumbers([r.overview, ...r.suggestions].join("\n"), known).length) {
      return { ...r, source: "model", ...base } satisfies Summary;
    }
  }
  return { ...plainSummary(stats), source: "stats", ...base } satisfies Summary;
}

export async function latestSummary(userId: string, goalId: string, days: Range) {
  const [row] = await getDb()
    .select({ output: generationJobs.output })
    .from(generationJobs)
    .where(
      and(
        eq(generationJobs.userId, userId),
        eq(generationJobs.type, "report_summary"),
        eq(generationJobs.status, "succeeded"),
        sql`${generationJobs.input} @> ${JSON.stringify({ goalId, days })}::jsonb`,
      ),
    )
    .orderBy(desc(generationJobs.createdAt))
    .limit(1);
  return {
    summary: (row?.output ?? null) as Summary | null,
    jobId: await findActiveJob(userId, summaryKey(goalId, days)),
  };
}
