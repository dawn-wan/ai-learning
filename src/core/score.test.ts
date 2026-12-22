import { describe, expect, it } from "vitest";
import { scoreRate } from "@/core/score";

describe("scoreRate", () => {
  it("计算得分率", () => {
    expect(scoreRate(9, 12)).toBe(0.75);
  });

  it("超出范围时按边界处理", () => {
    expect(scoreRate(13, 12)).toBe(1);
    expect(scoreRate(-1, 12)).toBe(0);
  });

  it("满分或得分无效时报错", () => {
    expect(() => scoreRate(1, 0)).toThrow(RangeError);
    expect(() => scoreRate(Number.NaN, 5)).toThrow(RangeError);
  });
});
