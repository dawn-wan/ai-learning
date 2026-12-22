import { expect, it } from "vitest";
import { multipleChoiceRate } from "./objective";

it("多选题：全对满分，漏选部分分，错选 0 分", () => {
  const correct = ["A", "B", "D"];
  expect(multipleChoiceRate(correct, ["D", "A", "B"])).toBe(1);
  expect(multipleChoiceRate(correct, ["A", "D"])).toBeCloseTo(2 / 3);
  expect(multipleChoiceRate(correct, ["A", "C"])).toBe(0);
  expect(multipleChoiceRate(correct, [])).toBe(0);
  expect(multipleChoiceRate(correct, ["A", "A"])).toBeCloseTo(1 / 3);
});
