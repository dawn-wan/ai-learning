import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { unknownNumbers } from "@/core/number-check";
import { closeDb, getDb } from "@/db";
import { attempts, mistakes } from "@/db/schema";
import { startPractice } from "@/features/practice/service";
import { forceVoid } from "@/features/questions/reports";
import { clearMocks, setMock } from "@/llm/adapters/mock";
import { gatewayConfig } from "@/llm/gateway";
import { createTestGoal } from "@/test-goal";
import { answerAll } from "@/test-practice";
import { createTestQueue } from "@/worker/test-queue";
import { loadStats, statsText } from "./stats";
import { latestSummary, requestSummary } from "./summary";

const queue = createTestQueue();
beforeAll(() => void (gatewayConfig.backoffMs = 0));
afterEach(clearMocks);
afterAll(closeDb);

async function setup() {
  const ctx = await createTestGoal(queue);
  const { id } = await startPractice(ctx.userId, {
    goalId: ctx.goalId,
    kpIds: [ctx.points[0].id, ctx.points[1].id],
    count: 6,
    difficulty: 3,
    types: ["single", "judge", "fill"],
  });
  await queue.drain();
  const list = await answerAll(ctx.userId, id, [true, false, false, true, true, false], 90_000);
  await queue.drain();
  return { ...ctx, list };
}

describe("学习分析", () => {
  it("页面数字和数据库统计一致，作废的题不计入", async () => {
    const { userId, goalId, list, points } = await setup();
    await forceVoid(userId, list[1].id);
    // 把两次作答挪到 10 天前
    for (const q of [list[0], list[2]]) {
      await getDb()
        .update(attempts)
        .set({ submittedAt: sql`now() - interval '10 days'` })
        .where(eq(attempts.questionId, q.id));
      await getDb()
        .update(mistakes)
        .set({ wrongAt: sql`now() - interval '10 days'` })
        .where(eq(mistakes.questionId, q.id));
    }
    const query = async (from: number, to: number) => {
      const { rows } = await getDb().execute<{ n: number; rate: number; ms: number }>(sql`
        select count(*)::int n, round(sum(score) * 100 / sum(max_score))::int rate,
               sum(duration_ms)::int ms
        from attempts where goal_id = ${goalId} and not voided and status = 'graded'
          and submitted_at between now() - make_interval(days => ${from}) and now() - make_interval(days => ${to})`);
      return { answered: rows[0].n, rate: rows[0].rate, minutes: Math.round(rows[0].ms / 60_000) };
    };
    const week = await loadStats(userId, goalId, 7);
    expect(week.current).toMatchObject(await query(1, 0));
    expect(week.current).toMatchObject({ answered: 3, wrong: 1 });
    expect(week.previous).toMatchObject(await query(12, 8));
    const month = await loadStats(userId, goalId, 30);
    expect(month.current).toMatchObject(await query(12, 0));
    expect(month.current.answered).toBe(5);
    const quarter = await loadStats(userId, goalId, 91);
    expect(quarter.trend).toHaveLength(13);
    for (const s of [week, month, quarter]) {
      expect(s.trend.reduce((n, t) => n + t.answered, 0)).toBe(s.current.answered);
      expect(s.trend.reduce((n, t) => n + t.wrong, 0)).toBe(s.current.wrong);
      expect(s.status.reduce((n, x) => n + x.count, 0)).toBe(points.length);
    }
    const count = async () =>
      getDb().$count(
        mistakes,
        and(eq(mistakes.goalId, goalId), sql`wrong_at > now() - interval '1 day'`),
      );
    expect(week.causes.reduce((n, c) => n + c.count, 0)).toBe(await count());
    expect(month.openMistakes).toBe(2);
    expect(month.weak.map((w) => w.name)).toContain(points[1].name);
  });

  it("AI 总结里的数字都来自统计", async () => {
    const { userId, goalId } = await setup();
    await requestSummary(userId, goalId, 7);
    expect((await latestSummary(userId, goalId, 7)).jobId).not.toBeNull();
    await queue.drain();
    const { summary, jobId } = await latestSummary(userId, goalId, 7);
    expect(jobId).toBeNull();
    expect(summary).toMatchObject({ source: "model" });
    const facts = statsText(await loadStats(userId, goalId, 7));
    expect(unknownNumbers(summary!.overview, facts)).toEqual([]);
    // 不同范围的总结分开保存
    expect((await latestSummary(userId, goalId, 30)).summary).toBeNull();
  });

  it("模型编造数字时重写一次，仍不对就改用统计直接生成", async () => {
    const { userId, goalId } = await setup();
    let calls = 0;
    setMock("report_summary", () => {
      calls++;
      return { overview: "预计能考 137 分", suggestions: ["每天多练 45 分钟"] };
    });
    await requestSummary(userId, goalId, 7);
    await queue.drain();
    const { summary } = await latestSummary(userId, goalId, 7);
    expect(calls).toBe(2);
    expect(summary).toMatchObject({ source: "stats" });
    const facts = statsText(await loadStats(userId, goalId, 7));
    expect(unknownNumbers([summary!.overview, ...summary!.suggestions].join("\n"), facts)).toEqual(
      [],
    );
  });

  it("没有作答时不能生成总结，页面数字为空而不是报错", async () => {
    const { userId, goalId } = await createTestGoal(queue);
    const s = await loadStats(userId, goalId, 30);
    expect(s.current).toEqual({ answered: 0, wrong: 0, rate: null, minutes: 0 });
    expect(s.weak).toEqual([]);
    await expect(requestSummary(userId, goalId, 30)).rejects.toThrow("还没有作答");
  });
});
