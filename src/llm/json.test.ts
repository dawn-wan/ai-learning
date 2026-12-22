import { describe, expect, it } from "vitest";
import { parseModelJson } from "./json";

const S = String.raw;

describe("parseModelJson", () => {
  it("单反斜杠的 LaTeX 不丢失", () => {
    expect(parseModelJson(S`{"a":"$\frac{1}{2}\times\alpha\neq\{0\}$"}`)).toEqual({
      a: S`$\frac{1}{2}\times\alpha\neq\{0\}$`,
    });
  });

  it("已正确转义的内容保持不变", () => {
    expect(
      parseModelJson(S`{"a":"$\\frac{1}{2}$ \\\\ 换行\n英文\nequal \"引号\" \u0041"}`),
    ).toEqual({
      a: '$\\frac{1}{2}$ \\\\ 换行\n英文\nequal "引号" A',
    });
  });

  it("允许代码块和前后说明", () => {
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseModelJson('结果如下：{"a":[1,2]} 以上。')).toEqual({ a: [1, 2] });
  });

  it("没有 JSON 或被截断时报错", () => {
    expect(() => parseModelJson("抱歉，我不能")).toThrow();
    expect(() => parseModelJson('{"a":[1,2')).toThrow();
  });
});
