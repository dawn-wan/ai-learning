import { influence } from "@/core/graph";
import { MASTERY } from "@/core/mastery";
import { kpPriority } from "@/core/schedule";
import type { KpMastery } from "./queries";

/** 每个知识点的提分优先级，见设计文档 6.2。没做过题的按一半掌握估计。 */
export function pointPriorities(
  points: { id: string; weight: number }[],
  edges: { from: string; to: string }[],
  mastery: Map<string, KpMastery>,
): Map<string, number> {
  const spread = influence(
    points.map((p) => p.id),
    edges,
  );
  return new Map(
    points.map((p) => {
      const s = mastery.get(p.id);
      return [
        p.id,
        kpPriority({
          weight: p.weight,
          mastery: s?.mastery ?? 0.5,
          retrievability: s?.retrievability ?? 1,
          influence: spread.get(p.id)!,
        }),
      ];
    }),
  );
}

/** 需要练习的知识点：做过题但还没到掌握。薄弱的在前，同类按优先级排。 */
export function weakPoints<T extends { id: string }>(
  points: T[],
  mastery: Map<string, KpMastery>,
  priority: Map<string, number>,
): T[] {
  const weak = (id: string) => mastery.get(id)?.status === "weak";
  return points
    .filter((p) => {
      const s = mastery.get(p.id);
      return weak(p.id) || (s?.status === "learning" && s.mastery < MASTERY.mastered.mastery);
    })
    .sort(
      (a, b) =>
        Number(weak(b.id)) - Number(weak(a.id)) || priority.get(b.id)! - priority.get(a.id)!,
    );
}
