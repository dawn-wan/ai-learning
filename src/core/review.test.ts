import { describe, expect, it } from "vitest";
import { autoRating, replayReviews, retrievability, type ReviewRating } from "./review";

describe("自动评级", () => {
  const base = { wrong: false, hintLevel: 0, durationMs: 60_000, estSeconds: 60 };
  it.each([
    ["做错", { wrong: true }, "again"],
    ["做错且很快", { wrong: true, durationMs: 1000 }, "again"],
    ["用了提示", { hintLevel: 1 }, "hard"],
    ["用了提示但很快", { hintLevel: 1, durationMs: 1000 }, "hard"],
    ["明显超时", { durationMs: 100_000 }, "hard"],
    ["正常做对", {}, "good"],
    ["用时不到一半", { durationMs: 20_000 }, "easy"],
  ] as const)("%s", (_, patch, rating) => {
    expect(autoRating({ ...base, ...patch })).toBe(rating);
  });
});

describe("复习间隔", () => {
  const start = Date.parse("2026-01-01T02:00:00Z");
  /** 每次都在到期时复习 */
  const run = (ratings: ReviewRating[]) => {
    let at = start;
    const log = [];
    for (const rating of ratings) {
      log.push({ attemptId: "", rating, at: new Date(at).toISOString() });
      at = replayReviews(log).dueAt.getTime();
    }
    const m = replayReviews(log);
    return { ...m, days: Math.round((m.dueAt.getTime() - m.lastReviewAt.getTime()) / 86_400_000) };
  };

  it("做对间隔变长，做错明显缩短，困难短于良好", () => {
    expect(run(["good"]).days).toBeLessThan(run(["good", "good"]).days);
    expect(run(["good", "good", "again"]).days).toBeLessThan(run(["good", "good"]).days / 3);
    expect(run(["good", "hard"]).days).toBeLessThan(run(["good", "good"]).days);
    expect(run(["good", "easy"]).days).toBeGreaterThan(run(["good", "good"]).days);
  });

  it("保持率随时间下降，到期时约 90%", () => {
    const m = run(["good", "good"]);
    const at = (d: number) =>
      retrievability(m, new Date(m.lastReviewAt.getTime() + d * 86_400_000));
    expect(at(0)).toBeCloseTo(1);
    expect(at(m.days)).toBeCloseTo(0.9, 1);
    expect(at(m.days * 4)).toBeLessThan(0.8);
  });
});
