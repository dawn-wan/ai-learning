import { describe, expect, it } from "vitest";
import { addEvidence, INITIAL_MASTERY, kpStatus, replayMastery, type Evidence } from "./mastery";

const ev = (rate: number, patch: Partial<Evidence> = {}): Evidence => ({
  rate,
  difficulty: 3,
  hintLevel: 0,
  factor: 1,
  ...patch,
});
const times = (n: number, e: Evidence) => Array.from({ length: n }, () => e);

describe("掌握度", () => {
  it.each([
    ["连对 3 题", times(3, ev(1)), 0.825, 2.71, 0.475, "learning"],
    ["连对 4 题", times(4, ev(1)), 0.862, 3.44, 0.534, "mastered"],
    ["连错 2 题", times(2, ev(0)), 0.23, 1.9, 0.388, "weak"],
  ] as const)("设计文档验算：%s", (_, list, m, e, c, status) => {
    const s = replayMastery(list);
    expect(s.mastery).toBeCloseTo(m, 3);
    expect(s.e).toBeCloseTo(e, 2);
    expect(s.confidence).toBeCloseTo(c, 3);
    expect(kpStatus(s, false)).toBe(status);
  });

  it("用提示做对的证据更弱；看答案等同做错", () => {
    const m = (hintLevel: number) => replayMastery([ev(1, { hintLevel })]).mastery;
    expect(m(0)).toBeGreaterThan(m(1));
    expect(m(1)).toBeGreaterThan(m(2));
    expect(m(3)).toBeCloseTo(replayMastery([ev(0)]).mastery);
  });

  it("难题做对加得多，简单题做错扣得多", () => {
    const m = (rate: number, difficulty: number) =>
      replayMastery([ev(rate, { difficulty })]).mastery;
    expect(m(1, 5)).toBeGreaterThan(m(1, 1));
    expect(m(0, 1)).toBeLessThan(m(0, 5));
  });

  it("没有作答是未知；掌握过且到期是需复习；掌握过又变弱是薄弱", () => {
    expect(kpStatus(null, false)).toBe("unknown");
    expect(kpStatus(INITIAL_MASTERY, true)).toBe("unknown");
    const mastered = replayMastery(times(5, ev(1)));
    expect(kpStatus(mastered, true)).toBe("due");
    const lapsed = times(5, ev(0)).reduce(addEvidence, mastered);
    expect(lapsed.everMastered).toBe(true);
    expect(kpStatus(lapsed, true)).toBe("weak");
  });
});
