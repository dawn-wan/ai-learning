import { describe, expect, it } from "vitest";
import { lessonWrite } from "./lesson";

const demo = lessonWrite.schema.parse(
  lessonWrite.mock({
    spec: "",
    points: [{ name: "方程", description: "", requirement: "" }],
    learned: [],
    materials: [],
  }),
);
const check = (blocks: unknown[]) => lessonWrite.schema.safeParse({ title: "x", blocks });

describe("课程必须写完整", () => {
  it("演示课程合格", () => {
    expect(check(demo.blocks).success).toBe(true);
  });

  it("写到一半就收尾、例题没有解答的不合格，并说明缺什么", () => {
    const texts = Array.from({ length: 4 }, () => demo.blocks[0]);
    const r = check(texts);
    expect(r.error!.issues.map((i) => i.message).join()).toMatch(/key_point.*example.*pitfall/);
    const bare = demo.blocks.map((b) => ({ ...b, steps: [] }));
    expect(check(bare).error!.issues[0].message).toContain("steps");
  });
});
