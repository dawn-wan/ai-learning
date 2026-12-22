const numbers = (s: string) =>
  [...s.normalize("NFKC").matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));

/**
 * 找出 text 里没有在 facts 中出现过的数字，用来核对模型写的总结。
 * 中文写法的比例无法对照，也算作不合格。列表序号不算。
 */
export function unknownNumbers(text: string, facts: string): string[] {
  const known = new Set(numbers(facts));
  const body = text.replace(/^\s*\d+[.、)]\s/gm, "");
  return [
    ...numbers(body)
      .filter((n) => !known.has(n))
      .map(String),
    ...(body.match(
      /百分之[零一二三四五六七八九十百]+|[一二三四五六七八九两]成|[一二两三四五六七八九十]+倍|[一二三四五六七八九十]+分之[一二三四五六七八九十]+/g,
    ) ?? []),
  ];
}
