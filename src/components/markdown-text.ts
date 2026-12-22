/**
 * 模型常用 \( \) 和 \[ \] 写公式，而渲染库只认 $ 和 $$，这里统一转换。
 * 代码块和行内代码保持原样。
 */
export function normalizeMath(source: string): string {
  return source
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(/\\\[([\s\S]+?)\\\]/g, (_, tex: string) => `\n$$\n${tex.trim()}\n$$\n`)
            .replace(/\\\(([\s\S]+?)\\\)/g, (_, tex: string) => `$${tex.trim()}$`),
    )
    .join("");
}
