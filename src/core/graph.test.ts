import { describe, expect, it } from "vitest";
import { influence, removeCycles, topoOrder, withDefaultPrerequisites } from "./graph";

const e = (from: string, to: string, confidence = 1) => ({ from, to, confidence });

describe("前置关系图", () => {
  it("每个环去掉置信度最低的一条", () => {
    const kept = removeCycles(
      ["a", "b", "c"],
      [e("a", "b", 0.9), e("b", "c", 0.3), e("c", "a", 0.8)],
    );
    expect(kept.map((x) => x.from + x.to).sort()).toEqual(["ab", "ca"]);
    expect(() => topoOrder(["a", "b", "c"], kept)).not.toThrow();
  });

  it("去掉自环、重复和不存在的节点", () => {
    expect(
      removeCycles(["a", "b"], [e("a", "a"), e("a", "b"), e("a", "b"), e("a", "x")]),
    ).toHaveLength(1);
  });

  it("拓扑排序：前置在前，其余保持原顺序", () => {
    expect(topoOrder(["a", "b", "c", "d"], [e("d", "a")])).toEqual(["b", "c", "d", "a"]);
    expect(() => topoOrder(["a", "b"], [e("a", "b"), e("b", "a")])).toThrow("环");
  });

  it("影响面按间接后继计算并归一化", () => {
    const m = influence(["a", "b", "c", "d"], [e("a", "b"), e("b", "c")]);
    expect([...m.values()]).toEqual([1, 0.5, 0, 0]);
  });
});

it("孤立的知识点默认以同模块的前一个为前置，已有关系的不变", () => {
  const points = ["a", "b", "c", "d"].map((id) => ({ id, moduleId: id === "d" ? "n" : "m" }));
  const edges = [{ from: "a", to: "b" }];
  expect(withDefaultPrerequisites(points, edges)).toEqual([...edges, { from: "b", to: "c" }]);
});
