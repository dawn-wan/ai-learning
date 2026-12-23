import { describe, expect, it } from "vitest";
import {
  countStudyDays,
  feasibility,
  kpPriority,
  phaseOf,
  planDay,
  streak,
  type Plan,
  type PlanInput,
} from "./schedule";

const many = <T extends object>(n: number, minutes: number, extra: (i: number) => T) =>
  Array.from({ length: n }, (_, i) => ({ id: String(i), minutes, ...extra(i) }));
const input = (patch: Partial<PlanInput> = {}): PlanInput => ({
  minutes: 60,
  phase: "learn",
  reviews: [],
  mistakes: [],
  points: [],
  lessons: [],
  ...patch,
});
const sum = (list: { minutes: number }[]) => list.reduce((s, x) => s + x.minutes, 0);
const total = (p: Plan) => sum([...p.reviews, ...p.mistakes, ...p.points, ...p.lessons]);

describe("每日排程", () => {
  const full = {
    reviews: many(50, 2, (i) => ({ retrievability: 0.9 - i / 100 })),
    mistakes: many(20, 6, (i) => ({ priority: i })),
    points: many(10, 10, () => ({})),
    lessons: many(10, 20, (i) => ({ priority: -i })),
  };

  it("任务再多也不超过设定时长，各类按上限分配", () => {
    const p = planDay(input(full));
    expect(total(p)).toBeLessThanOrEqual(60);
    expect(sum(p.reviews)).toBe(24);
    expect(sum(p.mistakes) + sum(p.points)).toBeLessThanOrEqual(18);
    expect(sum(p.lessons)).toBeGreaterThan(0);
    // 保持率最低的先复习，优先级最高的错题先强化
    expect(p.reviews[0].id).toBe("49");
    expect(p.mistakes[0].id).toBe("19");
  });

  it("某一类没有内容时，时间让给别的类别", () => {
    expect(sum(planDay(input({ lessons: full.lessons })).lessons)).toBe(60);
    expect(sum(planDay(input({ reviews: full.reviews })).reviews)).toBe(60);
    const p = planDay(input({ mistakes: full.mistakes, points: full.points }));
    expect(total(p)).toBe(60);
  });

  it("一课比每天的时间还长时，先学一部分", () => {
    const lessons = many(2, 40, () => ({ priority: 1 }));
    expect(planDay(input({ minutes: 30, lessons })).lessons).toEqual([{ id: "0", minutes: 30 }]);
    expect(planDay(input({ minutes: 8, lessons })).lessons).toEqual([]);
  });

  it("强化期少排新课，冲刺期不排新课", () => {
    expect(sum(planDay(input({ ...full, phase: "strengthen" })).lessons)).toBeLessThanOrEqual(18);
    expect(planDay(input({ ...full, phase: "sprint" })).lessons).toEqual([]);
  });

  it("空计划", () => expect(total(planDay(input()))).toBe(0));
});

describe("阶段、优先级和可行性", () => {
  it("按剩余时间切换阶段", () => {
    const at = (d: string) => phaseOf("2026-01-01", "2026-04-11", d);
    expect(at("2026-01-01")).toBe("learn");
    expect(at("2026-03-01")).toBe("learn");
    expect(at("2026-03-02")).toBe("strengthen");
    expect(at("2026-03-27")).toBe("sprint");
    expect(phaseOf("2026-01-01", null, "2030-01-01")).toBe("learn");
  });

  it("分值高、掌握差、影响面大的优先；遗忘会提高优先级", () => {
    const base = { weight: 10, mastery: 0.5, retrievability: 1, influence: 0 };
    const p = kpPriority(base);
    expect(p).toBeCloseTo(3.5);
    expect(kpPriority({ ...base, weight: 20 })).toBeGreaterThan(p);
    expect(kpPriority({ ...base, influence: 1 })).toBeCloseTo(p * 1.5);
    expect(kpPriority({ ...base, retrievability: 0.6 })).toBeGreaterThan(p);
    expect(kpPriority({ ...base, mastery: 0.9 })).toBe(0);
  });

  it("只数学习日，不含考试当天", () => {
    // 2026-01-05 是周一
    expect(countStudyDays("2026-01-05", "2026-01-12", [1, 2, 3, 4, 5])).toBe(5);
    expect(countStudyDays("2026-01-05", "2026-01-05", [1])).toBe(0);
  });

  it("时间不够时给出所需时长和可覆盖的分值", () => {
    const x = {
      today: "2026-01-05",
      exam: "2026-01-15",
      studyDays: [1, 2, 3, 4, 5, 6, 7],
      dailyMinutes: 18,
      lessons: [
        { minutes: 50, weight: 60 },
        { minutes: 100, weight: 40 },
      ],
      doneWeight: 0,
      targetRate: 0.8,
    };
    expect(feasibility(x)).toMatchObject({
      ok: false,
      needed: 270,
      available: 180,
      dailyNeeded: 27,
      coverage: 60,
    });
    expect(feasibility({ ...x, dailyMinutes: 27 })).toMatchObject({ ok: true, coverage: 100 });
    // 覆盖 60% 的分值，学会的部分按得 85% 算，约 51 分
    expect(feasibility(x).enough).toBe(false);
    expect(feasibility({ ...x, targetRate: 0.5 }).enough).toBe(true);
    expect(feasibility({ ...x, targetRate: null }).enough).toBe(false);
    expect(feasibility({ ...x, exam: "2026-01-05" }).dailyNeeded).toBeNull();
  });

  it("连续天数：今天没学不算中断", () => {
    const days = new Set(["2026-01-01", "2026-01-03", "2026-01-04"]);
    expect(streak(days, "2026-01-04")).toBe(2);
    expect(streak(days, "2026-01-05")).toBe(2);
    expect(streak(days, "2026-01-06")).toBe(0);
  });
});
