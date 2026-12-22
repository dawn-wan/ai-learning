export type Edge = { from: string; to: string; confidence: number };

/** 从 start 沿 next 能到达的所有节点，不含自己。 */
function reachable(start: string, next: Map<string, string[]>): Set<string> {
  const seen = new Set<string>();
  const stack = [...(next.get(start) ?? [])];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(next.get(id) ?? []));
  }
  return seen;
}

/** 直接或间接以 id 为前置的所有知识点。 */
export const descendants = (id: string, edges: { from: string; to: string }[]) =>
  reachable(id, adjacency(edges));

function adjacency(edges: { from: string; to: string }[]) {
  const next = new Map<string, string[]>();
  for (const e of edges) next.set(e.from, [...(next.get(e.from) ?? []), e.to]);
  return next;
}

/**
 * 去掉会形成环的前置关系。按置信度从高到低逐条加入，会成环的不要，
 * 所以每个环里被去掉的总是置信度最低的那条。同时去掉自环、重复和未知节点。
 */
export function removeCycles(ids: string[], edges: Edge[]): Edge[] {
  const known = new Set(ids);
  const kept: Edge[] = [];
  const next = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const e of [...edges].sort((a, b) => b.confidence - a.confidence)) {
    const key = `${e.from}>${e.to}`;
    if (e.from === e.to || seen.has(key) || !known.has(e.from) || !known.has(e.to)) continue;
    if (reachable(e.to, next).has(e.from)) continue;
    seen.add(key);
    next.set(e.from, [...(next.get(e.from) ?? []), e.to]);
    kept.push(e);
  }
  return kept;
}

/** 拓扑排序：前置在前；没有先后关系时保持 ids 原来的顺序。 */
export function topoOrder(ids: string[], edges: { from: string; to: string }[]): string[] {
  const position = new Map(ids.map((id, i) => [id, i]));
  const valid = edges.filter((e) => position.has(e.from) && position.has(e.to));
  const indegree = new Map(ids.map((id) => [id, 0]));
  for (const e of valid) indegree.set(e.to, indegree.get(e.to)! + 1);
  const next = adjacency(valid);
  const ready = ids.filter((id) => indegree.get(id) === 0);
  const out: string[] = [];
  while (ready.length) {
    let best = 0;
    for (let i = 1; i < ready.length; i++) {
      if (position.get(ready[i])! < position.get(ready[best])!) best = i;
    }
    const [id] = ready.splice(best, 1);
    out.push(id);
    for (const to of next.get(id) ?? []) {
      indegree.set(to, indegree.get(to)! - 1);
      if (indegree.get(to) === 0) ready.push(to);
    }
  }
  if (out.length < ids.length) throw new Error("前置关系中存在环");
  return out;
}

/** 影响面：直接或间接以它为前置的知识点数量，按最大值归一化到 0～1。 */
export function influence(
  ids: string[],
  edges: { from: string; to: string }[],
): Map<string, number> {
  const next = adjacency(edges);
  const counts = new Map(ids.map((id) => [id, reachable(id, next).size]));
  const max = Math.max(0, ...counts.values());
  return new Map(ids.map((id) => [id, max ? counts.get(id)! / max : 0]));
}

/**
 * 导入或手动新增的知识点没有任何前置关系，直接排课会过早出现。
 * 这类知识点默认以同模块的前一个为前置。points 要按学习顺序传入。
 */
export function withDefaultPrerequisites(
  points: { id: string; moduleId: string | null }[],
  edges: { from: string; to: string }[],
): { from: string; to: string }[] {
  const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
  const added = points.flatMap((p, i) => {
    const before = points[i - 1];
    return before && before.moduleId === p.moduleId && !linked.has(p.id)
      ? [{ from: before.id, to: p.id }]
      : [];
  });
  return [...edges, ...added];
}
