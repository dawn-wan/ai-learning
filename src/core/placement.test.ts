import { describe, expect, it } from "vitest";
import { nextProbe, PLACEMENT, type Probe } from "./placement";

/** 6 个模块，每个模块 8 个知识点依次为前置 */
const points = Array.from({ length: 48 }, (_, i) => ({
  id: `p${i}`,
  moduleId: `m${Math.floor(i / 8)}`,
  weight: 1 + (i % 8),
}));
const edges = points
  .slice(1)
  .flatMap((p, i) => (points[i].moduleId === p.moduleId ? [{ from: points[i].id, to: p.id }] : []));

const simulate = (answer: (kp: number, difficulty: number) => boolean) => {
  const probes: Probe[] = [];
  for (;;) {
    const next = nextProbe(points, edges, probes);
    if (!next) return probes;
    probes.push({ ...next, correct: answer(Number(next.kpId.slice(1)), next.difficulty) });
  }
};

describe("摸底选题", () => {
  it("25 题内结束，每个模块至少一题，不重复", () => {
    for (const answer of [() => true, () => false, (kp: number) => kp % 3 === 0]) {
      const probes = simulate(answer);
      expect(probes.length).toBeLessThanOrEqual(PLACEMENT.max);
      expect(probes.length).toBeGreaterThanOrEqual(PLACEMENT.min);
      expect(new Set(probes.map((p) => p.kpId)).size).toBe(probes.length);
      const modules = new Set(probes.map((p) => Math.floor(Number(p.kpId.slice(1)) / 8)));
      expect(modules.size).toBe(6);
    }
  });

  it("基础好的越测越难，基础差的越测越简单并往前追查", () => {
    const good = simulate(() => true);
    const bad = simulate(() => false);
    const avg = (p: Probe[]) => p.reduce((s, x) => s + x.difficulty, 0) / p.length;
    expect(avg(good)).toBeGreaterThan(3);
    expect(avg(bad)).toBeLessThan(2.5);
    // 第一题做错后，第二题是它的前置
    expect(bad[0]).toMatchObject({ kpId: "p7", difficulty: 3 });
    expect(bad[1]).toMatchObject({ kpId: "p6", difficulty: 2 });
    // 第一题做对后，去测别的模块
    expect(good[1].kpId).toBe("p15");
  });

  it("知识点很少时，测完就结束", () => {
    const few = points.slice(0, 3);
    const probes: Probe[] = [];
    for (let n = nextProbe(few, edges, probes); n; n = nextProbe(few, edges, probes)) {
      probes.push({ ...n, correct: true });
    }
    expect(probes).toHaveLength(3);
  });
});
