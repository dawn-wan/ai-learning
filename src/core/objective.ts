/**
 * 多选题得分：有错选得 0 分，选不全按选对的比例给分。
 * 例如 3 个正确选项选对 2 个，得三分之二。
 */
export function multipleChoiceRate(correct: string[], chosen: string[]): number {
  const picked = new Set(chosen);
  if (!picked.size || [...picked].some((k) => !correct.includes(k))) return 0;
  return picked.size / correct.length;
}

/** 分数统一保留到 0.01，避免 1/3 之类的长小数。 */
export const roundScore = (n: number) => Math.round(n * 100) / 100;
