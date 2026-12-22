/** 归一化：去掉空白和标点，统一大小写和全角字符，用于比较文字内容。 */
export function normalizeText(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}]/gu, "");
}

function bigrams(s: string): Map<string, number> {
  const chars = [...s];
  const m = new Map<string, number>();
  for (let i = 0; i < Math.max(1, chars.length - 1); i++) {
    const g = chars.slice(i, i + 2).join("");
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** 文本相似度 0～1（二元组 Dice 系数），适合短中文文本。 */
export function textSimilarity(a: string, b: string): number {
  const x = normalizeText(a);
  const y = normalizeText(b);
  if (x === y) return 1;
  if (!x || !y) return 0;
  const p = bigrams(x);
  const q = bigrams(y);
  let common = 0;
  let total = 0;
  for (const [g, n] of p) {
    common += Math.min(n, q.get(g) ?? 0);
    total += n;
  }
  for (const n of q.values()) total += n;
  return (2 * common) / total;
}
