/** 每题分值相同时只写一个数，否则逐题列出。 */
export const formatScores = (scores: number[]) =>
  new Set(scores).size === 1 ? String(scores[0]) : scores.join(",");

/** 解析「题数 + 分值」。返回字符串表示填写有误的原因。 */
export function parseScores(count: string, text: string): number[] | string {
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > 60) return "题数要在 1～60 之间";
  const list = text
    .split(/[,，、\s]+/)
    .filter(Boolean)
    .map(Number);
  if (!list.length || list.some((x) => !(x > 0 && x <= 100))) return "分值要是 0～100 之间的数";
  if (list.length === 1) return Array(n).fill(list[0]);
  return list.length === n ? list : `填了 ${list.length} 个分值，和题数 ${n} 不一致`;
}
