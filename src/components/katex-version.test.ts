import { createRequire } from "node:module";
import katex from "katex";
import { expect, it } from "vitest";

/** 页面样式来自 katex，公式由 rehype-katex 自带的 katex 生成；版本不同时类名对不上，「≠」和上下标会错位。 */
it("样式和生成公式用的 KaTeX 是同一个版本", () => {
  const require = createRequire(import.meta.url);
  const used = createRequire(require.resolve("rehype-katex"))("katex") as { version: string };
  expect(used.version).toBe(katex.version);
});
