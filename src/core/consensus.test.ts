import { expect, it } from "vitest";
import { consensus } from "./consensus";

const run = (...scores: number[]) => scores.map((score, i) => ({ id: `r${i}`, score }));
const pick = (runs: ReturnType<typeof run>[], ids = ["r0", "r1"]) => {
  const { items, agreed } = consensus(runs, ids, (x) => x.score);
  return { scores: ids.map((id) => items.get(id)?.score), agreed };
};

it("每个评分点分别取中间值，有分歧时标出", () => {
  expect(pick([run(1, 0), run(0, 0), run(1, 0.5)])).toEqual({ scores: [1, 0], agreed: false });
  expect(pick([run(1, 0), run(1, 0), run(1, 0)])).toEqual({ scores: [1, 0], agreed: true });
});

it("只有一两次结果时也能用，两次不同取较低的；缺少的评分点留空", () => {
  expect(pick([run(0.5, 1)])).toEqual({ scores: [0.5, 1], agreed: true });
  expect(pick([run(1, 1), run(0, 1)])).toEqual({ scores: [0, 1], agreed: false });
  expect(pick([run(1)])).toEqual({ scores: [1, undefined], agreed: true });
});
