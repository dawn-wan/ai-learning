import { describe, expect, it } from "vitest";
import {
  difficultyAt,
  examBreakdown,
  examDue,
  planPaper,
  predictScore,
  scaleRubric,
  sectionsTotal,
  type BlueprintSection,
} from "./exam";

/** 新课标数学卷的结构 */
const sections: BlueprintSection[] = [
  { name: "单选题", type: "single", scores: Array(8).fill(5), from: 1, to: 4 },
  { name: "多选题", type: "multiple", scores: [6, 6, 6], from: 2, to: 4 },
  { name: "填空题", type: "fill", scores: [5, 5, 5], from: 2, to: 4 },
  { name: "解答题", type: "solve", scores: [13, 15, 15, 17, 17], from: 2, to: 5 },
];
const weights = { a: 40, b: 30, c: 20, d: 10 };
const points = Object.entries(weights).flatMap(([moduleId, w]) =>
  Array.from({ length: 6 }, (_, i) => ({ id: `${moduleId}${i}`, moduleId, weight: w / 6 })),
);
/** 固定的伪随机数，结果可重复 */
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe("组卷", () => {
  it("题数、题型、分值和总分与蓝图一致，顺序不变，难度递增", () => {
    expect(sectionsTotal(sections)).toBe(150);
    const paper = planPaper({ sections, points, bank: [], random: seeded(1) });
    expect(paper.map((s) => [s.section, s.type, s.score])).toEqual(
      sections.flatMap((s) => s.scores.map((score) => [s.name, s.type, score])),
    );
    const solve = paper.filter((s) => s.type === "solve").map((s) => s.difficulty);
    expect(solve[0]).toBe(2);
    expect(solve.at(-1)).toBe(5);
    expect(solve).toEqual([...solve].sort());
    expect(difficultyAt({ from: 1, to: 3, scores: [10] }, 0)).toBe(3);
  });

  it("各模块的分值接近权重，知识点不重复", () => {
    for (const seed of [1, 7, 42, 99]) {
      const paper = planPaper({ sections, points, bank: [], random: seeded(seed) });
      for (const [moduleId, w] of Object.entries(weights)) {
        const got = paper
          .filter((s) => s.kpId.startsWith(moduleId))
          .reduce((n, s) => n + s.score, 0);
        // 误差不超过一道大题
        expect(Math.abs(got - w * 1.5)).toBeLessThanOrEqual(9);
      }
      expect(new Set(paper.map((s) => s.kpId)).size).toBeGreaterThanOrEqual(18);
    }
  });

  it("优先用题库里合适的题，一道题只用一次；题型或难度不符的不用", () => {
    const one: BlueprintSection[] = [
      { name: "单选题", type: "single", scores: [5, 5, 5], from: 3, to: 3 },
    ];
    const only = [{ id: "k", moduleId: "m", weight: 1 }];
    const bank = [
      { id: "far", kpId: "k", type: "single", difficulty: 5 },
      { id: "near", kpId: "k", type: "single", difficulty: 4 },
      { id: "exact", kpId: "k", type: "single", difficulty: 3 },
      { id: "fill", kpId: "k", type: "fill", difficulty: 3 },
    ] as const;
    const ids = planPaper({ sections: one, points: only, bank: [...bank] }).map(
      (s) => s.questionId,
    );
    expect(ids).toEqual(["exact", "near", null]);
  });

  it("权重全为 0 时平均分配；没有知识点时返回空", () => {
    const zero = points.map((p) => ({ ...p, weight: 0 }));
    const paper = planPaper({ sections, points: zero, bank: [], random: seeded(3) });
    expect(paper).toHaveLength(19);
    expect(new Set(paper.map((s) => s.kpId[0])).size).toBe(4);
    expect(planPaper({ sections, points: [], bank: [] })).toEqual([]);
  });
});

describe("评分点换算", () => {
  const rubric = [2, 1, 1, 2, 2, 1, 2, 1].map((score, i) => ({ id: String(i), score }));
  const total = (list: { score: number }[]) => list.reduce((s, r) => s + r.score, 0);

  it.each([5, 8, 12, 13, 15, 17, 20, 4, 12.5, 7.3])("换算到 %s 分，合计正好", (max) => {
    const out = scaleRubric(rubric, max);
    expect(total(out)).toBeCloseTo(max, 10);
    // 每项和按比例算出的值相差不到 1 分
    expect(out.every((r, i) => Math.abs(r.score - (rubric[i].score * max) / 12) < 1)).toBe(true);
  });

  it("满分是整数时每项都是整数，大小顺序不变", () => {
    const out = scaleRubric(rubric, 17).map((r) => r.score);
    expect(out.every(Number.isInteger)).toBe(true);
    expect(Math.min(out[0], out[3])).toBeGreaterThanOrEqual(Math.max(out[1], out[2]));
  });

  it("分值相同或没有评分点时原样返回", () => {
    expect(scaleRubric(rubric, 12)).toBe(rubric);
    expect(scaleRubric([], 12)).toEqual([]);
  });
});

describe("考试报告", () => {
  const row = (x: object) => ({
    section: "单选题",
    moduleId: "a",
    kpId: "a1",
    score: 5,
    maxScore: 5,
    voided: false,
    durationMs: 60_000,
    cause: null,
    ...x,
  });
  const r = examBreakdown([
    row({}),
    row({ score: 0, cause: "method" }),
    row({
      section: "解答题",
      moduleId: "b",
      kpId: "b1",
      score: 7.5,
      maxScore: 17,
      cause: "careless",
    }),
    row({ section: "解答题", moduleId: "b", kpId: "b2", score: 0.1, maxScore: 0.3 }),
    row({ score: 5, voided: true }),
    row({ score: null }),
  ]);

  it("各部分、各模块得分之和都等于总分", () => {
    const add = (list: { score: number }[]) => list.reduce((s, x) => s + x.score, 0);
    expect([r.score, r.max]).toEqual([12.6, 27.3]);
    expect(add(r.sections)).toBeCloseTo(r.score, 10);
    expect(add(r.modules)).toBeCloseTo(r.score, 10);
    expect(r.sections.map((s) => s.key)).toEqual(["单选题", "解答题"]);
  });

  it("作废和没批改的题不计分；丢分按错因和知识点汇总，从多到少", () => {
    expect([r.voided, r.pending, r.usedMs]).toEqual([1, 1, 360_000]);
    expect(r.causes).toEqual([
      { key: "careless", lost: 9.5 },
      { key: "method", lost: 5 },
      { key: "none", lost: 0.2 },
    ]);
    expect(r.points.map((p) => p.key)).toEqual(["b1", "a1", "b2"]);
  });
});

describe("预测分", () => {
  it("少于 2 次不预测", () => {
    expect(predictScore([], 150)).toBeNull();
    expect(predictScore([0.7], 150)).toBeNull();
  });

  it("成绩稳定时区间窄，起伏大时区间宽，近期权重更大", () => {
    const steady = predictScore([0.7, 0.7], 150)!;
    expect(steady).toEqual({ low: 99, high: 111, count: 2 });
    const uneven = predictScore([0.5, 0.9], 150)!;
    expect(uneven.high - uneven.low).toBeGreaterThan(steady.high - steady.low);
    const up = predictScore([0.5, 0.8], 100)!;
    const down = predictScore([0.8, 0.5], 100)!;
    expect(up.low + up.high).toBeGreaterThan(down.low + down.high);
  });

  it("不超出 0 到满分；只看最近 5 次", () => {
    expect(predictScore([1, 1], 150)!.high).toBe(150);
    expect(predictScore([0, 0], 150)!.low).toBe(0);
    expect(predictScore([0, 0, 0.8, 0.8, 0.8, 0.8, 0.8], 100)).toEqual({
      low: 76,
      high: 84,
      count: 5,
    });
  });
});

describe("模考安排", () => {
  it("按阶段间隔安排，考前两天不安排", () => {
    const due = (phase: "learn" | "strengthen" | "sprint", sinceLast: number | null, days = 30) =>
      examDue({ phase, sinceLast, daysToExam: days });
    expect([due("learn", 13), due("learn", 14)]).toEqual([false, true]);
    expect([due("strengthen", 6), due("strengthen", 7)]).toEqual([false, true]);
    expect([due("sprint", 3), due("sprint", 4)]).toEqual([false, true]);
    expect(due("sprint", null)).toBe(true);
    expect(due("sprint", null, 2)).toBe(false);
    expect(examDue({ phase: "learn", sinceLast: null, daysToExam: null })).toBe(false);
  });
});
