import { describe, expect, it } from "vitest";
import { questionGenerate, type GenerateInput } from "@/llm/tasks/question";
import { checkDraft, mathProblem } from "./rules";
import { QUESTION_TYPE_KEYS, type QuestionType } from "./types";

const input = (type: QuestionType): GenerateInput => ({
  spec: "",
  point: { name: "一元一次方程", module: "方程", description: "", requirement: "" },
  type,
  difficulty: 3,
  count: 1,
  maxScore: 12,
  avoid: [],
  existingCount: 4,
  related: [],
  variant: null,
  materials: [],
});
const draft = (type: QuestionType) =>
  questionGenerate.schema.parse(questionGenerate.mock(input(type))).questions[0];

describe("checkDraft", () => {
  it.each(QUESTION_TYPE_KEYS)("演示题通过检查：%s", (type) => {
    expect(checkDraft(draft(type), type, 12)).toBeTypeOf("object");
  });

  it("打乱选项后，答案仍指向正确的那个", () => {
    for (let i = 0; i < 20; i++) {
      const q = checkDraft(draft("single"), "single", 5);
      if (typeof q === "string" || q.answer.kind !== "choice") throw new Error("不应该失败");
      const { keys } = q.answer;
      expect(q.options.find((o) => o.key === keys[0])?.text).toBe("$x=5$");
    }
  });

  it("拦下不合格的题", () => {
    const single = draft("single");
    const bad = (patch: Partial<typeof single>, type: QuestionType = "single") =>
      checkDraft({ ...draft(type), ...patch }, type, 12);
    const [a, b, c, d] = single.options;
    expect(bad({ options: [a, a, c, d] })).toBe("选项重复");
    expect(bad({ options: [a, { ...b, correct: true }, c, d] })).toContain("2 个正确选项");
    expect(bad({ options: [b, c, d] })).toContain("0 个正确选项");
    expect(bad({ options: [a, { ...b, mistake: "" }, c, d] })).toContain("典型错误");
    expect(bad({ options: [a, b, c, { ...d, text: "以上都不对" }] })).toContain("依赖其他选项");
    expect(bad({ stem: "如图所示，求角度" })).toContain("图片");
    expect(bad({ stem: "计算 $\\frac{1}{$ 的值" })).toContain("无法渲染");
    expect(bad({ steps: [] })).toBe("缺少解析");
    expect(bad({ blanks: [["1"], ["2"]] }, "fill")).toContain("1 个空");
    expect(bad({ rubric: [{ point: "x", score: 5 }] }, "solve")).toContain("应为 12 分");
    expect(bad({ finalAnswer: "" }, "solve")).toContain("最终结果");
  });
});

it("公式检查忽略代码和转义的美元符号", () => {
  expect(mathProblem("`$x` 售价 \\$5，$\\frac12$")).toBeNull();
  expect(mathProblem("价格 $5")).toContain("成对");
  expect(mathProblem("\\(\\frac{1}{2}\\) 和 \\[x^2\\]")).toBeNull();
});
