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

/** 两个向量的余弦相似度。 */
export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    x += a[i] * a[i];
    y += b[i] * b[i];
  }
  return x && y ? dot / Math.sqrt(x * y) : 0;
}
