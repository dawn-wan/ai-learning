/** 从资料里找和知识点相关的段落。中文按相邻两字、西文按单词匹配，不依赖向量模型。 */

export function terms(text: string): string[] {
  const out: string[] = [];
  for (const [run] of text
    .normalize("NFKC")
    .toLowerCase()
    .matchAll(/[\p{Script=Han}]+|[\p{L}\p{N}]+/gu)) {
    if (!/\p{Script=Han}/u.test(run)) out.push(run);
    else if (run.length === 1) out.push(run);
    else for (let i = 0; i < run.length - 1; i++) out.push(run.slice(i, i + 2));
  }
  return out;
}

/** 提问里常见、但和内容无关的说法，分词前去掉 */
const COMMON =
  /为什么|是什么|什么|怎么样?|如何|这个|那个|这里|那里|这一?步|一下|可以|请问|老师|没?看?不?懂|不明白|[是的了吗呢吧啊]|\b(?:the|is|an?|of|to|what|how|why)\b/gi;

export const RETRIEVE = {
  k1: 1.2,
  b: 0.75,
  /** 段落至少要包含某一行查询词（按稀有程度加权）的这个比例，否则算不相关 */
  minCoverage: 0.35,
  /** 向量相似度达到这个值也算相关 */
  minCosine: 0.6,
  /** 两种排名合并时的平滑常数 */
  fusion: 60,
};

export type Passage = {
  text: string;
  /** 和查询的向量相似度，没有向量时为 null */ cosine?: number | null;
};

/**
 * 返回相关段落的下标，最相关的在前。都不相关时返回空数组。
 * 查询的每一行是一个独立的主题，和其中一行相关就算相关，这样主题多时不会互相稀释。
 */
export function retrieve(query: string, passages: Passage[], limit: number): number[] {
  const topics = query
    .split("\n")
    .map((line) => [...new Set(terms(line.replace(COMMON, " ")))])
    .filter((t) => t.length);
  const wanted = [...new Set(topics.flat())];
  if (!passages.length) return [];
  const docs = passages.map((p) => {
    const counts = new Map<string, number>();
    const all = terms(p.text);
    for (const t of all) counts.set(t, (counts.get(t) ?? 0) + 1);
    return { counts, length: all.length };
  });
  const average = docs.reduce((s, d) => s + d.length, 0) / docs.length || 1;
  const idf = new Map(
    wanted.map((t) => {
      const n = docs.filter((d) => d.counts.has(t)).length;
      return [t, Math.log(1 + (docs.length - n + 0.5) / (n + 0.5))];
    }),
  );
  const weight = (list: string[]) => list.reduce((s, t) => s + idf.get(t)!, 0);

  const scored = docs.map((d, index) => {
    let score = 0;
    for (const t of wanted) {
      const n = d.counts.get(t);
      if (!n) continue;
      const norm = RETRIEVE.k1 * (1 - RETRIEVE.b + (RETRIEVE.b * d.length) / average);
      score += (idf.get(t)! * n * (RETRIEVE.k1 + 1)) / (n + norm);
    }
    const cosine = passages[index].cosine ?? null;
    return {
      index,
      score,
      cosine,
      related:
        topics.some(
          (t) => weight(t.filter((x) => d.counts.has(x))) >= RETRIEVE.minCoverage * weight(t),
        ) ||
        (cosine !== null && cosine >= RETRIEVE.minCosine),
    };
  });

  const rank = (value: (s: (typeof scored)[number]) => number) =>
    new Map([...scored].sort((a, b) => value(b) - value(a)).map((s, i) => [s.index, i]));
  const byText = rank((s) => s.score);
  const byVector = scored.some((s) => s.cosine !== null) ? rank((s) => s.cosine ?? -1) : null;
  const fused = (i: number) =>
    1 / (RETRIEVE.fusion + byText.get(i)!) +
    (byVector ? 1 / (RETRIEVE.fusion + byVector.get(i)!) : 0);
  return scored
    .filter((s) => s.related)
    .sort((a, b) => fused(b.index) - fused(a.index) || a.index - b.index)
    .slice(0, limit)
    .map((s) => s.index);
}
