import type { QuestionType } from "@/features/questions/types";

export type BlueprintSection = {
  name: string;
  type: QuestionType;
  /** 每道题的分值，长度就是题数 */
  scores: number[];
  /** 难度从第一题的 from 逐步到最后一题的 to */
  from: number;
  to: number;
};

/** 考试作答的截止宽限：到点那一刻正在路上的保存请求仍然有效。 */
export const GRACE_MS = 10_000;

const sum = (list: number[]) => list.reduce((s, x) => s + x, 0);
/** 避免 0.1 + 0.2 这类误差 */
const tidy = (n: number) => Math.round(n * 100) / 100;

export const sectionsTotal = (sections: BlueprintSection[]) =>
  tidy(sum(sections.flatMap((s) => s.scores)));

/** 第 i 题的难度，整个部分从易到难。 */
export const difficultyAt = (s: Pick<BlueprintSection, "from" | "to" | "scores">, i: number) =>
  s.scores.length < 2 ? s.to : Math.round(s.from + ((s.to - s.from) * i) / (s.scores.length - 1));

export type PaperSlot = {
  section: string;
  type: QuestionType;
  difficulty: number;
  score: number;
  kpId: string;
  questionId: string | null;
};

type Point = { id: string; moduleId: string; weight: number };
type BankQuestion = { id: string; kpId: string; type: QuestionType; difficulty: number };

/** 按权重随机取一个。 */
function pickWeighted<T extends { weight: number }>(list: T[], random: () => number): T {
  const total = sum(list.map((x) => Math.max(x.weight, 0.01)));
  let r = random() * total;
  return list.find((x) => (r -= Math.max(x.weight, 0.01)) < 0) ?? list.at(-1)!;
}

/**
 * 按蓝图组一张卷子。
 * 1. 分值大的题先选模块，每次给还欠最多分的模块，使各模块得到的分值接近它的权重。
 * 2. 在模块里优先用题库里现成的题，没有再按权重挑一个知识点，留空等出题。
 * 3. 一个知识点尽量只考一次。
 */
export function planPaper(input: {
  sections: BlueprintSection[];
  points: Point[];
  /** 可以用于考试的题 */
  bank: BankQuestion[];
  random?: () => number;
}): PaperSlot[] {
  const { points, bank } = input;
  const random = input.random ?? Math.random;
  if (!points.length) return [];
  const weights = new Map<string, number>();
  for (const p of points) weights.set(p.moduleId, (weights.get(p.moduleId) ?? 0) + p.weight);
  const totalWeight = sum([...weights.values()]);
  const total = sectionsTotal(input.sections);
  const owed = new Map(
    [...weights].map(([id, w]) => [
      id,
      total * (totalWeight > 0 ? w / totalWeight : 1 / weights.size),
    ]),
  );
  const usedKps = new Map<string, number>();
  const usedQuestions = new Set<string>();

  const slots = input.sections.flatMap((s) =>
    s.scores.map((score, i) => ({
      section: s.name,
      type: s.type,
      difficulty: difficultyAt(s, i),
      score,
    })),
  );
  const out: PaperSlot[] = new Array(slots.length);
  const order = slots.map((_, i) => i).sort((a, b) => slots[b].score - slots[a].score || a - b);
  for (const i of order) {
    const slot = slots[i];
    const moduleId = [...owed].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    owed.set(moduleId, owed.get(moduleId)! - slot.score);
    const own = points.filter((p) => p.moduleId === moduleId);
    const least = Math.min(...own.map((p) => usedKps.get(p.id) ?? 0));
    const fresh = own.filter((p) => (usedKps.get(p.id) ?? 0) === least);
    const available = fresh.flatMap((p) => {
      const list = pickable(bank, { ...slot, kpId: p.id }, usedQuestions);
      return list.length ? [{ ...p, list }] : [];
    });
    let kpId: string;
    let questionId: string | null = null;
    if (available.length) {
      const chosen = pickWeighted(available, random);
      kpId = chosen.id;
      questionId = chosen.list[Math.floor(random() * chosen.list.length)].id;
      usedQuestions.add(questionId);
    } else {
      kpId = pickWeighted(fresh, random).id;
    }
    usedKps.set(kpId, (usedKps.get(kpId) ?? 0) + 1);
    out[i] = { ...slot, kpId, questionId };
  }
  return out;
}

/** 题库里能放进这个位置的题：同一知识点、同一题型，难度相差不超过 1，最接近的优先。 */
export function pickable<T extends BankQuestion>(
  bank: T[],
  slot: { kpId: string; type: QuestionType; difficulty: number },
  used: Set<string>,
): T[] {
  const list = bank.filter(
    (q) =>
      q.kpId === slot.kpId &&
      q.type === slot.type &&
      !used.has(q.id) &&
      Math.abs(q.difficulty - slot.difficulty) <= 1,
  );
  const best = Math.min(...list.map((q) => Math.abs(q.difficulty - slot.difficulty)));
  return list.filter((q) => Math.abs(q.difficulty - slot.difficulty) === best);
}

/**
 * 把评分点换算到新的满分，合计严格等于满分，每项尽量是整数。
 * 用最大余数法：先取整数部分，剩下的分给小数部分最大的几项。
 */
export function scaleRubric<T extends { score: number }>(rubric: T[], maxScore: number): T[] {
  const total = sum(rubric.map((r) => r.score));
  if (!rubric.length || total <= 0 || total === maxScore) return rubric;
  // 满分带小数，或评分点比满分还多时，用 0.5 分一档
  const unit = Number.isInteger(maxScore) && maxScore >= rubric.length ? 1 : 0.5;
  const units = Math.floor(maxScore / unit);
  const raw = rubric.map((r) => (r.score / total) * units);
  const out = raw.map(Math.floor);
  const order = raw.map((x, i) => ({ i, rest: x - out[i] })).sort((a, b) => b.rest - a.rest);
  const left = units - sum(out);
  for (let k = 0; k < left; k++) out[order[k % order.length].i]++;
  const scores = out.map((n) => n * unit);
  // 满分不是 0.5 的倍数时，零头给分值最大的一项
  scores[scores.indexOf(Math.max(...scores))] += tidy(maxScore - sum(scores));
  return rubric.map((r, i) => ({ ...r, score: tidy(scores[i]) }));
}

/** 预测分：至少要有这么多次模考 */
export const MIN_MOCKS = 2;
const RECENT_MOCKS = 5;
const DECAY = 0.7;
/** 区间至少上下各 4%：题目难度和真卷有差别，不能显得过于精确 */
const MIN_MARGIN = 0.04;

/**
 * 用最近几次模考估算考试得分区间，越近的权重越大，成绩起伏越大区间越宽。
 * rates 按时间从早到晚排列，取值 0～1。
 */
export function predictScore(
  rates: number[],
  fullScore: number,
): { low: number; high: number; count: number } | null {
  if (rates.length < MIN_MOCKS) return null;
  const recent = rates.slice(-RECENT_MOCKS).reverse();
  const weights = recent.map((_, i) => DECAY ** i);
  const total = sum(weights);
  const mean = sum(recent.map((r, i) => r * weights[i])) / total;
  const variance = sum(recent.map((r, i) => weights[i] * (r - mean) ** 2)) / total;
  const margin = Math.max(MIN_MARGIN, Math.sqrt(variance * (1 + 1 / recent.length)));
  const at = (rate: number) => Math.round(Math.min(1, Math.max(0, rate)) * fullScore);
  return { low: at(mean - margin), high: at(mean + margin), count: recent.length };
}

/** 两次模考之间至少隔几天。学习期用阶段小测，不安排完整模考。 */
export const EXAM_EVERY = { learn: 14, strengthen: 7, sprint: 4 } as const;
/** 考前最后几天不再安排模考 */
const REST_BEFORE_EXAM = 2;

/** 今天该不该安排小测或模考。sinceLast 为空表示这个阶段需要的测验还没做过。 */
export function examDue(x: {
  phase: keyof typeof EXAM_EVERY;
  daysToExam: number | null;
  sinceLast: number | null;
}): boolean {
  if (x.daysToExam === null || x.daysToExam <= REST_BEFORE_EXAM) return false;
  return x.sinceLast === null || x.sinceLast >= EXAM_EVERY[x.phase];
}

export type ReportRow = {
  section: string;
  moduleId: string;
  /** 丢分算在哪个知识点上：错因分析定位到的，没有就用题目的主知识点 */
  kpId: string;
  /** 还没批改时为 null */
  score: number | null;
  maxScore: number;
  voided: boolean;
  durationMs: number;
  cause: string | null;
};

type Part = { key: string; score: number; max: number; count: number };

/** 考试报告的全部数字。作废的题不计入得分，也不计入满分。 */
export function examBreakdown(rows: ReportRow[]) {
  const valid = rows.filter((r) => !r.voided);
  const graded = valid.filter((r) => r.score !== null);
  const group = (keyOf: (r: ReportRow) => string): Part[] =>
    [...Map.groupBy(graded, keyOf)].map(([key, list]) => ({
      key,
      score: tidy(sum(list.map((r) => r.score!))),
      max: tidy(sum(list.map((r) => r.maxScore))),
      count: list.length,
    }));
  const lostBy = (keyOf: (r: ReportRow) => string) =>
    [...Map.groupBy(graded, keyOf)]
      .map(([key, list]) => ({
        key,
        lost: tidy(sum(list.map((r) => r.maxScore - r.score!))),
      }))
      .filter((x) => x.lost > 0)
      .sort((a, b) => b.lost - a.lost);
  return {
    score: tidy(sum(graded.map((r) => r.score!))),
    max: tidy(sum(graded.map((r) => r.maxScore))),
    /** 还没批改完的题数 */
    pending: valid.length - graded.length,
    voided: rows.length - valid.length,
    usedMs: sum(rows.map((r) => r.durationMs)),
    sections: group((r) => r.section),
    modules: group((r) => r.moduleId).sort((a, b) => a.score / a.max - b.score / b.max),
    causes: lostBy((r) => r.cause ?? "none"),
    points: lostBy((r) => r.kpId),
  };
}

/** 按分值分配的参考用时，不含检查时间。 */
export const suggestedMs = (score: number, total: number, durationMin: number) =>
  total ? (score / total) * durationMin * 60_000 * 0.9 : 0;
