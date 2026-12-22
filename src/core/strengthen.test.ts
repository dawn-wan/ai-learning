import { describe, expect, it } from "vitest";
import { batchSize, remainingToday, replayTraining, type TrainEvent } from "./strengthen";

/** o 做对，x 做错，r 重学完，l 复习时做错 */
const run = (s: string) => {
  const events: TrainEvent[] = [];
  for (const c of s) {
    const base = { attemptId: "a", date: "2026-01-01" };
    const { stage } = replayTraining(events);
    const level = stage === "variant" || stage === "transfer" ? stage : "similar";
    if (c === "r") events.push({ type: "relearn", date: base.date });
    else if (c === "l") events.push({ type: "lapse", ...base });
    else events.push({ type: "answer", level, correct: c === "o", ...base });
  }
  return replayTraining(events);
};

describe("强化状态机", () => {
  it.each([
    ["", "similar"],
    ["o", "similar"],
    ["oo", "variant"],
    ["oxo", "similar"],
    ["oxoo", "variant"],
    ["xx", "relearn"],
    ["xox", "relearn"],
    ["xxo", "relearn"],
    ["xxr", "similar"],
    ["xxrx", "similar"],
    ["oox", "similar"],
    ["ooo", "transfer"],
    ["ooox", "variant"],
    ["oooo", "done"],
    ["oooox", "done"],
    ["oooor", "done"],
    ["ol", "similar"],
    ["ool", "variant"],
    ["ooool", "similar"],
    ["oooolxx", "relearn"],
  ])("%s → %s", (events, stage) => expect(run(events).stage).toBe(stage));

  it("不是当前阶段的作答不推进状态", () => {
    const answer = { type: "answer", attemptId: "a", level: "similar", correct: true } as const;
    const events = Array.from({ length: 4 }, () => ({ ...answer, date: "2026-01-01" }));
    expect(replayTraining(events).stage).toBe("variant");
  });

  it("每批题数和每日上限", () => {
    expect(["", "o", "oo", "ooo", "oooo", "xx"].map((s) => batchSize(run(s)))).toEqual([
      2, 1, 1, 1, 0, 0,
    ]);
    const e = (date: string): TrainEvent => ({
      type: "answer",
      attemptId: "a",
      level: "similar",
      correct: true,
      date,
    });
    const events = [...Array(4).fill(e("2026-01-01")), e("2026-01-02")];
    expect(remainingToday(events, "2026-01-01")).toBe(1);
    expect(remainingToday(events, "2026-01-02")).toBe(4);
    expect(remainingToday(Array(9).fill(e("2026-01-02")), "2026-01-02")).toBe(0);
  });
});
