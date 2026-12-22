/** 得分率，范围 0～1。满分必须大于 0；得分超出范围时按边界处理。 */
export function scoreRate(score: number, maxScore: number): number {
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0) {
    throw new RangeError(`无效的分数：${score} / ${maxScore}`);
  }
  return Math.min(1, Math.max(0, score / maxScore));
}
