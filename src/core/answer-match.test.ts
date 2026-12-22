import { describe, expect, it } from "vitest";
import { matchAnswer } from "./answer-match";

describe("matchAnswer", () => {
  it.each([
    ["1/2", "0.5"],
    ["\\frac{1}{2}", "1/2"],
    ["$\\dfrac{1}{2}$", "０．５"],
    ["\\frac{1}{2}", "50%"],
    ["2\\sqrt{2}", "√8"],
    ["\\frac{\\sqrt{3}}{3}", "1/sqrt(3)"],
    ["x^2-1", "(x-1)(x+1)"],
    ["x²+2x+1", "(x+1)^2"],
    ["\\sin^2 x+\\cos^2 x", "1+0*x"],
    ["\\frac{\\pi}{2}", "0.5π"],
    ["x=4", "4"],
    ["y=2x+1", "y=1+2x"],
    ["x=2 或 x=3", "3，2"],
    ["\\{2,3\\}", "3、2"],
    ["1000", "1,000"],
    ["(2,+\\infty)", "(2, +∞)"],
    ["(1/2,3)", "(0.5, 3)"],
    ["Beijing", "beijing "],
    ["光合作用", "光合作用。"],
    ["-3", "－3"],
    ["2ab", "2ba"],
  ])("相同：%s 和 %s", (a, b) => expect(matchAnswer(a, b)).toBe(true));

  it.each([
    ["1/3", "0.333"],
    ["-3", "3"],
    ["(1,2)", "(2,1)"],
    ["[1,2]", "(1,2)"],
    ["2x+1", "2x-1"],
    ["x=2 或 x=3", "2 或 4"],
    ["4", ""],
    ["\\sqrt{2}", "1.414"],
  ])("不同：%s 和 %s", (a, b) => expect(matchAnswer(a, b)).toBe(false));

  it.each([
    ["on", "no"],
    ["listen", "silent"],
    ["光合作用", "植物把光能变成化学能"],
    ["x>2", "(2,+\\infty)"],
    ["5cm", "5"],
    ["Co", "CO"],
    ["x=2 或 x=3", "2"],
  ])("代码判断不了，交给模型：%s 和 %s", (a, b) => expect(matchAnswer(a, b)).toBeNull());
});
