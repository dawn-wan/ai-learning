import { describe, expect, it } from "vitest";
import { splitText } from "./chunk";
import { retrieve, terms } from "./retrieve";

describe("分词", () => {
  it("中文取相邻两字，西文和数字按单词，忽略大小写和全角", () => {
    expect(terms("等差数列 The ＡＢＣ 2x")).toEqual(["等差", "差数", "数列", "the", "abc", "2x"]);
  });
});

describe("检索", () => {
  const passages = [
    { text: "等差数列的通项公式：第 n 项等于首项加上公差的倍数。" },
    { text: "圆锥曲线包括椭圆、双曲线和抛物线。" },
    { text: "等比数列的前 n 项和要分公比是否为 1 讨论。" },
    { text: "本书由某出版社出版，版权所有。" },
  ];
  it("最相关的在前，不相关的不返回", () => {
    const r = retrieve("等差数列的通项公式", passages, 3);
    expect(r[0]).toBe(0);
    expect(r).not.toContain(1);
    expect(r).not.toContain(3);
  });
  it("没有相关内容、没有资料、查询为空时返回空数组", () => {
    expect(retrieve("光合作用的过程", passages, 3)).toEqual([]);
    expect(retrieve("等差数列", [], 3)).toEqual([]);
    expect(retrieve("", passages, 3)).toEqual([]);
  });
  it("一次查多个主题时互不稀释，疑问词不参与匹配", () => {
    const query = ["这里为什么要这样做呢", "光合作用的过程", "细胞的结构", "抛物线"].join("\n");
    expect(retrieve(query, passages, 3)).toEqual([1]);
    expect(retrieve("什么是什么？\n为什么", [{ text: "什么是函数，为什么学它" }], 3)).toEqual([]);
  });
  it("有向量时，用词不同但意思相近的也能找到", () => {
    const r = retrieve(
      "圆的方程",
      [
        { text: "平面上到定点距离相等的点的集合", cosine: 0.8 },
        { text: "函数的单调性", cosine: 0.2 },
      ],
      2,
    );
    expect(r).toEqual([0]);
  });
});

describe("切块", () => {
  it("短段落合并，不超过上限，不丢内容", () => {
    const text = Array.from({ length: 30 }, (_, i) => `第${i}段，内容。`).join("\n\n");
    const r = splitText(text, 50);
    expect(r.every((c) => c.length <= 50)).toBe(true);
    expect(r.join("\n")).toBe(text.replaceAll("\n\n", "\n"));
  });
  it("长段落优先在句子处切开，没有标点就按长度切", () => {
    expect(splitText("一二三四五。六七八九十。", 7)).toEqual(["一二三四五。", "六七八九十。"]);
    expect(splitText("x".repeat(25), 10).map((s) => s.length)).toEqual([10, 10, 5]);
    expect(splitText(" \n\u3000\n")).toEqual([]);
  });
});
