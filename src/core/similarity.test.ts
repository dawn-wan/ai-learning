import { expect, it } from "vitest";
import { textSimilarity } from "./similarity";

it("忽略标点、空白和全半角；内容不同则相似度低", () => {
  expect(textSimilarity("解方程（2x＋3＝11）。", "解方程 (2x+3=11)")).toBe(1);
  expect(textSimilarity("一元二次方程", "一元二次方程的解法")).toBeGreaterThan(0.7);
  expect(textSimilarity("等差数列", "椭圆的性质")).toBeLessThan(0.2);
  expect(textSimilarity("", "a")).toBe(0);
});
