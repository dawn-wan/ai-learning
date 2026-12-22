import { describe, expect, it } from "vitest";
import { unknownNumbers } from "./number-check";

describe("核对总结里的数字", () => {
  const facts = "- 作答 12 题，得分率 75%\n- 用时 30.5 分钟";
  it.each([
    ["做了 12 题，得分率 75%。", []],
    ["全角 １２ 题", []],
    ["1. 先复习\n2. 再做题", []],
    ["提高到 90%", ["90"]],
    ["用时 30 分钟", ["30"]],
    ["大约八成做对，比上周多两倍", ["八成", "两倍"]],
    ["三分之一做错，百分之七十五做对", ["三分之一", "百分之七十五"]],
    ["一次成功，十分努力", []],
  ])("%s", (text, bad) => expect(unknownNumbers(text, facts).sort()).toEqual([...bad].sort()));
});
