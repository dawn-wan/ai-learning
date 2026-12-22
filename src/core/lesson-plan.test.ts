import { expect, it } from "vitest";
import { groupLessons } from "./lesson-plan";

const kp = (id: string, parentId: string, estMinutes: number) => ({ id, parentId, estMinutes });

it("只合并同模块相邻的小知识点，每课不超过 3 个、40 分钟", () => {
  const groups = groupLessons([
    kp("a", "m1", 10),
    kp("b", "m1", 10),
    kp("c", "m1", 10),
    kp("d", "m1", 10),
    kp("e", "m1", 35),
    kp("f", "m2", 60),
    kp("g", "m1", 5),
  ]);
  expect(groups.map((g) => g.map((k) => k.id).join(""))).toEqual(["abc", "d", "e", "f", "g"]);
});
