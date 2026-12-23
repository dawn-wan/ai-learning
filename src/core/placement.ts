import { descendants } from "./graph";

export const PLACEMENT = { min: 15, max: 25, startDifficulty: 3, chase: 2 } as const;

export type Probe = { kpId: string; difficulty: number; correct: boolean };
type Point = { id: string; moduleId: string; weight: number };
type Edge = { from: string; to: string };

const clamp = (d: number) => Math.min(5, Math.max(1, d));

/**
 * 决定摸底的下一题，返回 null 表示可以结束。
 * 每个知识点最多测一次。做错时先追查它的前置；每个模块至少一题；
 * 之后按权重测剩下的，能从已有结果推断的（会的知识点的前置、不会的知识点的后续）放到最后。
 */
export function nextProbe(
  points: Point[],
  edges: Edge[],
  probes: Probe[],
): { kpId: string; difficulty: number } | null {
  if (probes.length >= PLACEMENT.max) return null;
  const asked = new Set(probes.map((p) => p.kpId));
  const byId = new Map(points.map((p) => [p.id, p]));
  const open = points.filter((p) => !asked.has(p.id)).sort((a, b) => b.weight - a.weight);
  if (!open.length) return null;

  // 每个模块各自的难度：做对升一级，做错降一级
  const level = (moduleId: string) =>
    probes
      .filter((p) => byId.get(p.kpId)?.moduleId === moduleId)
      .reduce((d, p) => clamp(d + (p.correct ? 1 : -1)), PLACEMENT.startDifficulty as number);

  const covered = new Set(probes.map((p) => byId.get(p.kpId)?.moduleId));
  const untested = new Set(points.map((p) => p.moduleId)).difference(covered).size;

  // 连续追查有上限，并且给还没测过的模块留出题数，避免一直停在一个模块里
  const last = probes.at(-1);
  const streak = probes.length - 1 - probes.findLastIndex((p) => p.correct);
  if (
    last &&
    !last.correct &&
    streak % (PLACEMENT.chase + 1) !== 0 &&
    PLACEMENT.max - probes.length > untested
  ) {
    const before = new Set(edges.filter((e) => e.to === last.kpId).map((e) => e.from));
    const prerequisite = open.find((p) => before.has(p.id));
    if (prerequisite) return { kpId: prerequisite.id, difficulty: clamp(last.difficulty - 1) };
  }

  const moduleWeight = new Map<string, number>();
  for (const p of points) {
    moduleWeight.set(p.moduleId, (moduleWeight.get(p.moduleId) ?? 0) + p.weight);
  }
  const uncovered = open
    .filter((p) => !covered.has(p.moduleId))
    .sort(
      (a, b) =>
        moduleWeight.get(b.moduleId)! - moduleWeight.get(a.moduleId)! || b.weight - a.weight,
    )[0];

  const inferred = new Set<string>();
  const reversed = edges.map((e) => ({ from: e.to, to: e.from }));
  for (const p of probes) {
    for (const id of descendants(p.kpId, p.correct ? reversed : edges)) inferred.add(id);
  }
  const next =
    uncovered ??
    open.find((p) => !inferred.has(p.id)) ??
    (probes.length < PLACEMENT.min ? open[0] : undefined);
  return next ? { kpId: next.id, difficulty: level(next.moduleId) } : null;
}

/** 开始前先准备好这些知识点的题：每个模块一个，其余按权重。 */
export function placementWarmup(points: Point[], limit = 12): string[] {
  const sorted = [...points].sort((a, b) => b.weight - a.weight);
  const first = [...new Map(sorted.toReversed().map((p) => [p.moduleId, p])).values()];
  return [...new Set([...first, ...sorted].map((p) => p.id))].slice(0, limit);
}

/**
 * 从摸底结果判断哪些知识点已经会了，不用再学。
 * 中等以上难度做对算会，它的前置也算会；没做对的知识点不算，也不通过它往前推断。
 */
export function knownPoints(edges: Edge[], probes: Probe[]): Set<string> {
  const missed = new Set(probes.filter((p) => !p.correct).map((p) => p.kpId));
  const passed = probes.filter((p) => p.correct && p.difficulty >= PLACEMENT.startDifficulty);
  const usable = edges.filter((e) => !missed.has(e.from) && !missed.has(e.to));
  const reversed = usable.map((e) => ({ from: e.to, to: e.from }));
  return new Set(passed.flatMap((p) => [p.kpId, ...descendants(p.kpId, reversed)]));
}
