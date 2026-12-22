import { expect, it } from "vitest";
import { formatScores, parseScores } from "./scores";

it("分值的填写和显示", () => {
  expect(parseScores("3", "5")).toEqual([5, 5, 5]);
  expect(parseScores("3", "13，15、17")).toEqual([13, 15, 17]);
  expect(parseScores("2", "13,15,17")).toContain("不一致");
  expect(parseScores("0", "5")).toContain("题数");
  expect(parseScores("2", "abc")).toContain("分值");
  expect(parseScores("2", "")).toContain("分值");
  expect(formatScores([5, 5])).toBe("5");
  expect(formatScores([13, 15])).toBe("13,15");
});
