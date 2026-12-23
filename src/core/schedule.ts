import { addDays, daysBetween, weekday } from "@/lib/time";

/** 考试型目标按剩余时间分阶段，见设计文档 6.4。 */
export const PHASES = {
  learn: { label: "学习期", review: 0.4, strengthen: 0.3, lesson: 1 },
  strengthen: { label: "强化期", review: 0.4, strengthen: 0.5, lesson: 0.3 },
  sprint: { label: "冲刺期", review: 0.4, strengthen: 0.6, lesson: 0 },
} as const;
export type Phase = keyof typeof PHASES;

export function phaseOf(start: string, exam: string | null, today: string): Phase {
  if (!exam) return "learn";
  const total = daysBetween(start, exam);
  if (total <= 0) return "sprint";
  const ratio = daysBetween(start, today) / total;
  return ratio < 0.6 ? "learn" : ratio < 0.85 ? "strengthen" : "sprint";
}

/** 薄弱点优先级，见设计文档 6.2。 */
export const kpPriority = (x: {
  weight: number;
  mastery: number;
  retrievability: number;
  influence: number;
}) => x.weight * Math.max(0, 0.85 - x.mastery * x.retrievability) * (1 + 0.5 * x.influence);

type Item = { id: string; minutes: number };
export type PlanInput = {
  minutes: number;
  phase: Phase;
  reviews: (Item & { retrievability: number })[];
  mistakes: (Item & { priority: number })[];
  /** 需要练习的知识点，已按优先级排好，薄弱的前置在前 */
  points: Item[];
  /** 前置已经具备的新课 */
  lessons: (Item & { priority: number })[];
};
export type Plan = {
  reviews: Item[];
  mistakes: Item[];
  points: Item[];
  lessons: Item[];
};

/** 新课比剩余时间长时，至少要有这么多分钟才安排先学一部分。 */
const MIN_LESSON = 10;

/**
 * 安排一天的任务，总时长不超过 minutes。
 * 先按各类上限分配，某一类用不完的时间让给后面的类别，最后还有剩余就突破上限补满。
 */
export function planDay(input: PlanInput): Plan {
  const caps = PHASES[input.phase];
  let left = input.minutes;
  const plan: Plan = { reviews: [], mistakes: [], points: [], lessons: [] };
  const queue = {
    reviews: [...input.reviews].sort((a, b) => a.retrievability - b.retrievability),
    mistakes: [...input.mistakes].sort((a, b) => b.priority - a.priority),
    points: [...input.points],
    lessons: [...input.lessons].sort((a, b) => b.priority - a.priority),
  };
  /** 从队列里依次取放得下的，返回用掉的时间 */
  const take = (kind: "reviews" | "mistakes" | "points", budget: number) => {
    let used = 0;
    const rest: Item[] = [];
    for (const item of queue[kind]) {
      if (item.minutes <= Math.min(budget - used, left)) {
        plan[kind].push({ id: item.id, minutes: item.minutes });
        used += item.minutes;
        left -= item.minutes;
      } else {
        rest.push(item);
      }
    }
    (queue[kind] as Item[]) = rest;
    return used;
  };
  const strengthen = (budget: number) => {
    const used = take("mistakes", budget);
    take("points", budget - used);
  };

  take("reviews", input.minutes * caps.review);
  strengthen(input.minutes * caps.strengthen);

  let lessonBudget = input.minutes * caps.lesson;
  while (queue.lessons.length) {
    const room = Math.min(left, lessonBudget);
    const index = queue.lessons.findIndex((l) => l.minutes <= room);
    if (index >= 0) {
      const [l] = queue.lessons.splice(index, 1);
      plan.lessons.push({ id: l.id, minutes: l.minutes });
      left -= l.minutes;
      lessonBudget -= l.minutes;
      continue;
    }
    // 整课放不下：先学一部分，明天继续
    if (room >= MIN_LESSON) {
      const l = queue.lessons.shift()!;
      plan.lessons.push({ id: l.id, minutes: Math.floor(room) });
      left -= Math.floor(room);
    }
    break;
  }

  take("reviews", left);
  strengthen(left);
  return plan;
}

/** 课程之外的练习、复习和强化时间，相对课程时长的倍数。 */
const OVERHEAD = 1.8;

/** 从今天到考试前一天，一共有多少个学习日。 */
export function countStudyDays(today: string, exam: string, studyDays: number[]): number {
  let n = 0;
  for (let d = today; d < exam; d = addDays(d, 1)) if (studyDays.includes(weekday(d))) n++;
  return n;
}

/** 学会的内容大约能拿到的得分率，和薄弱点优先级里的目标掌握度一致 */
const EXPECTED_RATE = 0.85;

/** 估算考前能不能学完。时间不够时给出需要的每日时长，以及只学高分值内容能覆盖多少分值。 */
export function feasibility(x: {
  today: string;
  exam: string;
  studyDays: number[];
  dailyMinutes: number;
  /** 还没学完的课 */
  lessons: { minutes: number; weight: number }[];
  /** 已经学完的部分占的分值 */
  doneWeight: number;
  /** 目标得分率 0～1；不是考试时为空 */
  targetRate: number | null;
}) {
  const days = countStudyDays(x.today, x.exam, x.studyDays);
  const needed = Math.round(x.lessons.reduce((s, l) => s + l.minutes, 0) * OVERHEAD);
  const available = days * x.dailyMinutes;
  let left = available / OVERHEAD;
  let coverage = x.doneWeight;
  const byValue = [...x.lessons].sort((a, b) => b.weight / b.minutes - a.weight / a.minutes);
  for (const l of byValue) {
    if (l.minutes > left) continue;
    left -= l.minutes;
    coverage += l.weight;
  }
  return {
    ok: needed <= available,
    days,
    needed,
    available,
    /** 学完全部内容每天需要的分钟数；没有学习日时为 null */
    dailyNeeded: days ? Math.ceil(needed / days) : null,
    /** 按现有时间优先学高分值内容，能覆盖的分值百分比 */
    coverage: Math.min(100, coverage),
    /** 虽然学不完，但能覆盖的部分够得到目标分 */
    enough: x.targetRate !== null && (coverage / 100) * EXPECTED_RATE >= x.targetRate,
  };
}

/** 连续学习天数：今天还没学时，从昨天开始数。 */
export function streak(dates: Set<string>, today: string): number {
  let d = dates.has(today) ? today : addDays(today, -1);
  let n = 0;
  for (; dates.has(d); d = addDays(d, -1)) n++;
  return n;
}
