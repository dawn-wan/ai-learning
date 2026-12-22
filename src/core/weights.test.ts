import { expect, it } from "vitest";
import { distributeWeights } from "./weights";

it("权重合计 100，模块等于其下知识点之和，空模块不占权重", () => {
  const w = distributeWeights([
    {
      id: "m1",
      weight: 30,
      points: [
        { id: "a", importance: 1 },
        { id: "b", importance: 3 },
      ],
    },
    { id: "m2", weight: 10, points: [{ id: "c", importance: 5 }] },
    { id: "m3", weight: 60, points: [] },
  ]);
  expect(w.get("m1")).toBe(75);
  expect(w.get("a")! + w.get("b")!).toBeCloseTo(75);
  expect(w.get("b")).toBeCloseTo(56.25);
  expect(w.get("c")).toBe(25);
  expect(w.has("m3")).toBe(false);
});
