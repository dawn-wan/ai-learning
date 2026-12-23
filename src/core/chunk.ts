/** 切块：按段落合并到接近上限；太长的段落按句子切，再不行按长度切。 */
export function splitText(text: string, max = 700): string[] {
  const pieces = text
    .replace(/\r\n?/g, "\n")
    .split(/\n+/)
    .map((s) => s.replace(/[\t \u3000]+/g, " ").trim())
    .filter(Boolean)
    .flatMap((p) => (p.length <= max ? [p] : splitLong(p, max)));
  const out: string[] = [];
  for (const p of pieces) {
    const last = out.at(-1);
    if (last !== undefined && last.length + 1 + p.length <= max)
      out[out.length - 1] = `${last}\n${p}`;
    else out.push(p);
  }
  return out;
}

function splitLong(text: string, max: number): string[] {
  const out: string[] = [];
  let current = "";
  for (const s of text.split(/(?<=[。！？；.!?;])/)) {
    if (current && current.length + s.length > max) {
      out.push(current);
      current = "";
    }
    current += s;
    while (current.length > max) {
      out.push(current.slice(0, max));
      current = current.slice(max);
    }
  }
  if (current) out.push(current);
  return out;
}
