/** 错题强化状态机，见设计文档 6.5。 */
export type Stage = "similar" | "variant" | "transfer" | "relearn" | "done";

export const STAGES: Record<Stage, string> = {
  similar: "同类题",
  variant: "变式题",
  transfer: "迁移题",
  relearn: "先重学",
  done: "已攻克",
};

export type TrainLevel = "similar" | "variant" | "transfer";

export type TrainEvent =
  | { type: "answer"; attemptId: string; level: TrainLevel; correct: boolean; date: string }
  /** 看完讲解或补完前置 */
  | { type: "relearn"; date: string }
  /** 攻克之后又做错 */
  | { type: "lapse"; attemptId: string; date: string };

export type TrainState = { stage: Stage; streak: number; wrong: number };

export const TRAIN = { streakToPass: 2, wrongToRelearn: 2, dailyLimit: 5 } as const;

const at = (stage: Stage): TrainState => ({ stage, streak: 0, wrong: 0 });

export function step(s: TrainState, e: TrainEvent): TrainState {
  if (e.type === "lapse") return s.stage === "done" ? at("similar") : s;
  if (e.type === "relearn") return s.stage === "relearn" ? at("similar") : s;
  // 同一道错题开了两份练习时，不是当前阶段的作答不推进状态
  if (e.level !== s.stage) return s;
  switch (s.stage) {
    case "similar": {
      if (e.correct) {
        const streak = s.streak + 1;
        return streak >= TRAIN.streakToPass ? at("variant") : { ...s, streak };
      }
      const wrong = s.wrong + 1;
      return wrong >= TRAIN.wrongToRelearn ? at("relearn") : { ...s, streak: 0, wrong };
    }
    case "variant":
      return at(e.correct ? "transfer" : "similar");
    case "transfer":
      return at(e.correct ? "done" : "variant");
    default:
      return s;
  }
}

export const replayTraining = (events: TrainEvent[]) => events.reduce(step, at("similar"));

/** 今天还能练几道。 */
export const remainingToday = (events: TrainEvent[], today: string) =>
  Math.max(
    0,
    TRAIN.dailyLimit - events.filter((e) => e.type === "answer" && e.date === today).length,
  );

/** 当前阶段一次出几道题。 */
export function batchSize(s: TrainState): number {
  if (s.stage === "similar") return TRAIN.streakToPass - s.streak;
  return s.stage === "variant" || s.stage === "transfer" ? 1 : 0;
}
