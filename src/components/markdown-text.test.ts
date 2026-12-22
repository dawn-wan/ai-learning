import { describe, expect, it } from "vitest";
import { normalizeMath } from "./markdown-text";

describe("normalizeMath", () => {
  it("转换行内和独立公式的写法", () => {
    expect(normalizeMath("设 \\(x+1\\) 为")).toBe("设 $x+1$ 为");
    expect(normalizeMath("\\[ a^2 \\]")).toBe("\n$$\na^2\n$$\n");
  });

  it("不改动已有的 $ 写法和代码", () => {
    expect(normalizeMath("$x$ 和 `\\(x\\)`")).toBe("$x$ 和 `\\(x\\)`");
    expect(normalizeMath("```\n\\(x\\)\n```")).toBe("```\n\\(x\\)\n```");
  });
});
