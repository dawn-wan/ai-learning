import { and, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import { CAUSE_KEYS, CAUSES, type Cause } from "@/core/causes";
import { KP_STATUS, type KpStatus } from "@/core/mastery";
import { getDb } from "@/db";
import { attempts, mistakes, users } from "@/db/schema";
import { getGoal } from "@/features/goals/service";
import { isWrong } from "@/features/mistakes/sync";
import { pointPriorities, weakPoints } from "@/features/progress/priority";
import { loadMastery } from "@/features/progress/queries";
import { loadSyllabus } from "@/features/syllabus/service";
import { addDays, daysBetween, localDate, startOfLocalDay } from "@/lib/time";

/** 可选的时间范围。13 周的数据按周汇总。 */
export const RANGES = { 7: "近 7 天", 30: "近 30 天", 91: "近 13 周" } as const;
export type Range = keyof typeof RANGES;
export const rangeSchema = z.coerce
  .number()
  .pipe(z.union([z.literal(7), z.literal(30), z.literal(91)]));

type Totals = { answered: number; wrong: number; rate: number | null; minutes: number };
type Row = { score: number | null; maxScore: number; hintLevel: number; durationMs: number };

/** 得分率、错题数都从这里算，页面各处数字因此一致。 */
function totals(rows: Row[]): Totals {
  const max = rows.reduce((s, r) => s + r.maxScore, 0);
  const score = rows.reduce((s, r) => s + (r.score ?? 0), 0);
  return {
    answered: rows.length,
    wrong: rows.filter(isWrong).length,
    rate: max ? Math.round((score / max) * 100) : null,
    minutes: Math.round(rows.reduce((s, r) => s + r.durationMs, 0) / 60_000),
  };
}

const short = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

/** 薄弱点分析的全部数字，都由代码统计。作废和还没批改的作答不计入。 */
export async function loadStats(userId: string, goalId: string, days: Range, now = new Date()) {
  const db = getDb();
  const goal = await getGoal(userId, goalId);
  const [user] = await db.select({ tz: users.timezone }).from(users).where(eq(users.id, userId));
  const today = localDate(user.tz, now);
  const start = addDays(today, 1 - days);
  const previous = addDays(start, -days);
  const at = (d: string) => startOfLocalDay(user.tz, d);

  const [rows, wrong, { modules, points, edges }, mastery] = await Promise.all([
    db
      .select({
        at: attempts.submittedAt,
        score: attempts.score,
        maxScore: attempts.maxScore,
        hintLevel: attempts.hintLevel,
        durationMs: attempts.durationMs,
      })
      .from(attempts)
      .where(
        and(
          eq(attempts.goalId, goalId),
          eq(attempts.status, "graded"),
          eq(attempts.voided, false),
          gte(attempts.submittedAt, at(previous)),
          lt(attempts.submittedAt, at(addDays(today, 1))),
        ),
      ),
    db
      .select({
        cause: mistakes.cause,
        manual: mistakes.manual,
        wrongAt: mistakes.wrongAt,
        status: mistakes.status,
      })
      .from(mistakes)
      .where(eq(mistakes.goalId, goalId)),
    loadSyllabus(goal.syllabusId),
    loadMastery(goalId, now),
  ]);

  const current = rows.filter((r) => r.at >= at(start));
  const size = days === 91 ? 7 : 1;
  const buckets = Array.from({ length: days / size }, (_, i) => {
    const from = addDays(start, i * size);
    return { from, to: addDays(from, size - 1), rows: [] as typeof rows };
  });
  for (const r of current) {
    const i = Math.floor(daysBetween(start, localDate(user.tz, r.at)) / size);
    buckets[i].rows.push(r);
  }

  const recent = wrong.filter((m) => m.wrongAt >= at(start) && m.wrongAt < at(addDays(today, 1)));
  // 自己加入的题不是做错的，用户没填错因时不算进错因分布
  const count = (cause: Cause | null) =>
    recent.filter((m) => m.cause === cause && (cause || !m.manual)).length;
  const priority = pointPriorities(points, edges, mastery);
  const statusOf = (id: string): KpStatus => mastery.get(id)?.status ?? "unknown";
  return {
    goalId,
    title: goal.title,
    today,
    days,
    current: totals(current),
    previous: totals(rows.filter((r) => r.at < at(start))),
    trend: buckets.map((b) => ({
      label: size === 1 ? short(b.from) : `${short(b.from)}–${short(b.to)}`,
      ...totals(b.rows),
    })),
    causes: [
      ...CAUSE_KEYS.map((k) => ({ key: k as string, label: CAUSES[k] as string, count: count(k) })),
      { key: "none", label: "还没有分析", count: count(null) },
    ]
      .filter((c) => c.count)
      .sort((a, b) => b.count - a.count),
    status: (Object.keys(KP_STATUS) as KpStatus[]).map((s) => ({
      status: s,
      count: points.filter((p) => statusOf(p.id) === s).length,
    })),
    openMistakes: wrong.filter((m) => m.status !== "mastered").length,
    masteredMistakes: wrong.filter((m) => m.status === "mastered").length,
    points: points.length,
    weak: weakPoints(points, mastery, priority).map((p) => {
      const s = mastery.get(p.id)!;
      return {
        id: p.id,
        name: p.name,
        status: s.status,
        mastery: Math.round(s.mastery * 100),
        weight: Math.round(p.weight * 10) / 10,
        attempts: s.attemptCount,
      };
    }),
    modules,
    mastery,
  };
}

export type Stats = Awaited<ReturnType<typeof loadStats>>;

/** 给模型看的统计结果。总结里出现的数字只能来自这里。 */
export function statsText(s: Stats): string {
  const { current: c, previous: p } = s;
  const lines = [
    `统计范围：最近 ${s.days} 天`,
    `作答 ${c.answered} 题，做错 ${c.wrong} 题，得分率 ${c.rate ?? 0}%，用时 ${c.minutes} 分钟`,
    p.answered
      ? `再往前 ${s.days} 天：作答 ${p.answered} 题，得分率 ${p.rate}%，用时 ${p.minutes} 分钟`
      : "再往前没有作答，无法比较",
    `知识点共 ${s.points} 个：${s.status.map((x) => `${KP_STATUS[x.status]} ${x.count} 个`).join("，")}`,
    `错题：已攻克 ${s.masteredMistakes} 道，还没攻克 ${s.openMistakes} 道`,
    s.causes.length &&
      `这段时间的错因：${s.causes.map((x) => `${x.label} ${x.count} 道`).join("，")}`,
    ...s.weak
      .slice(0, 5)
      .map(
        (w, i) =>
          `优先要补的第 ${i + 1} 项：${w.name}，掌握度 ${w.mastery}%，占全部内容 ${w.weight}%`,
      ),
  ];
  return lines.filter(Boolean).join("\n");
}
