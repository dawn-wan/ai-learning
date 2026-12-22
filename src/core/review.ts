import { DefaultScheduler, Rating } from "ts-fsrs";

/** 间隔复习。用 FSRS-6 并关闭短期步骤，间隔都是整天，方便按天排计划。 */
const scheduler = await DefaultScheduler({
  version: "FSRS-6",
  desiredRetention: 0.9,
  enableShortTerm: false,
  enableFuzz: false,
  learningSteps: [],
  relearningSteps: [],
  maximumInterval: 365,
});

const GRADES = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
} as const;
export type ReviewRating = keyof typeof GRADES;

export type ReviewLog = { attemptId: string; rating: ReviewRating; at: string };
export type Memory = {
  stability: number;
  difficulty: number;
  lastReviewAt: Date;
  dueAt: Date;
};

/** 评级由作答自动得出，不用用户自评。 */
export function autoRating(a: {
  wrong: boolean;
  hintLevel: number;
  durationMs: number;
  estSeconds: number;
}): ReviewRating {
  if (a.wrong) return "again";
  const ratio = a.durationMs / 1000 / a.estSeconds;
  if (a.hintLevel > 0 || ratio > 1.5) return "hard";
  return ratio < 0.5 ? "easy" : "good";
}

/** 从复习记录重放出当前的记忆状态。 */
export function replayReviews(log: ReviewLog[]): Memory {
  if (!log.length) throw new RangeError("复习记录为空");
  let card = scheduler.newCard({ now: new Date(log[0].at) });
  for (const r of log) {
    card = scheduler.review({ card, grade: GRADES[r.rating], now: new Date(r.at) }).card;
  }
  return {
    stability: card.stability,
    difficulty: card.difficulty,
    lastReviewAt: new Date(log.at(-1)!.at),
    dueAt: card.dueAt,
  };
}

/** 当前的记忆保持率，0～1。 */
export function retrievability(m: Omit<Memory, "dueAt">, now: Date): number {
  const days = Math.max(0, (now.getTime() - m.lastReviewAt.getTime()) / 86_400_000);
  return scheduler.model.forgettingCurve(m, days);
}
