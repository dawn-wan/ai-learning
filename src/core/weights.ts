/**
 * 分配知识点权重：模块之间按模块权重，模块内部按重要程度，全部知识点合计 100。
 * 没有知识点的模块不参与分配。
 */
export function distributeWeights(
  modules: { id: string; weight: number; points: { id: string; importance: number }[] }[],
): Map<string, number> {
  const active = modules.filter((m) => m.points.length > 0);
  const total = active.reduce((s, m) => s + Math.max(m.weight, 0), 0);
  const result = new Map<string, number>();
  for (const m of active) {
    const share = total > 0 ? Math.max(m.weight, 0) / total : 1 / active.length;
    const sum = m.points.reduce((s, p) => s + p.importance, 0);
    result.set(m.id, share * 100);
    for (const p of m.points) result.set(p.id, share * 100 * (p.importance / sum));
  }
  return result;
}
