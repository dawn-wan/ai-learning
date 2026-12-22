/**
 * 同一份作答独立批改几次，每个评分点取中间的结果。
 * 实测单次批改约 8% 会偏离，三次取中能去掉大部分偶然偏差。
 */
export function consensus<T extends { id: string }>(
  runs: T[][],
  ids: string[],
  value: (item: T) => number,
): { items: Map<string, T>; agreed: boolean } {
  const items = new Map<string, T>();
  let agreed = true;
  for (const id of ids) {
    const votes = runs
      .flatMap((r) => r.find((x) => x.id === id) ?? [])
      .sort((a, b) => value(a) - value(b));
    if (!votes.length) continue;
    items.set(id, votes[Math.floor((votes.length - 1) / 2)]);
    if (value(votes[0]) !== value(votes.at(-1)!)) agreed = false;
  }
  return { items, agreed };
}
