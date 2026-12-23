import { describe, expect, it } from "vitest";
import { makeDocx, makePdf } from "@/test-files";
import { htmlToText, parseMaterial } from "./parse";
import { detectKind } from "./service";

const long = "Arithmetic sequence has a common difference";

describe("PDF", () => {
  it("按页提取文字，跳过没有文字的页并说明", async () => {
    const r = await parseMaterial("pdf", makePdf([`${long} one`, "", `${long} three`]));
    expect(r.pages).toEqual([
      { page: 1, text: `${long} one` },
      { page: 3, text: `${long} three` },
    ]);
    expect(r.pageCount).toBe(3);
    expect(r.note).toContain("第 2页");
  });
  it("扫描版、损坏的文件给出明确提示", async () => {
    await expect(parseMaterial("pdf", makePdf(["", "", ""]))).rejects.toThrow("扫描版");
    // 只有页码的扫描件
    await expect(parseMaterial("pdf", makePdf(["1", "2", "3"]))).rejects.toThrow("扫描版");
    await expect(parseMaterial("pdf", Buffer.from("%PDF-1.4 坏的"))).rejects.toThrow("损坏");
  });
});

describe("Word", () => {
  it("提取段落、公式和转义字符，按分页标页码", async () => {
    const docx = makeDocx(
      `<w:p><w:r><w:t>第一段 a &lt; b</w:t></w:r><w:r><w:t xml:space="preserve"> 续</w:t></w:r></w:p>` +
        `<w:p><m:oMath><m:r><m:t>x=1</m:t></m:r></m:oMath></w:p>` +
        `<w:p><w:r><w:lastRenderedPageBreak/><w:t>第二页</w:t></w:r></w:p>`,
    );
    const r = await parseMaterial("docx", docx);
    expect(r.pages).toEqual([
      { page: 1, text: "第一段 a < b 续\nx=1" },
      { page: 2, text: "第二页" },
    ]);
  });
  it("没有分页信息时不标页码；不是 docx 时提示", async () => {
    const r = await parseMaterial("docx", makeDocx("<w:p><w:r><w:t>内容</w:t></w:r></w:p>"));
    expect(r.pages).toEqual([{ page: null, text: "内容" }]);
    await expect(parseMaterial("docx", Buffer.from("不是压缩包".repeat(10)))).rejects.toThrow(
      "只支持 .docx",
    );
  });
});

describe("网页和文本", () => {
  it("只留正文，去掉脚本、样式和导航", () => {
    const body = "等差数列的通项公式。".repeat(30);
    const html = `<html><head><title>t</title><style>x{}</style></head><body><nav>首页</nav>
      <article><h1>数列</h1><p>第一<b>段</b></p><p>${body}</p><script>alert(1)</script></article>
      <footer>版权</footer></body></html>`;
    expect(htmlToText(html)).toBe(`数列\n第一段\n${body}`);
  });
  it("识别国标编码", async () => {
    // 「数列」的 GBK 编码
    const gbk = Buffer.from([0xca, 0xfd, 0xc1, 0xd0]);
    expect((await parseMaterial("text", gbk)).pages[0].text).toBe("数列");
    const html = Buffer.concat([Buffer.from('<meta charset="gbk"><p>'), gbk]);
    expect((await parseMaterial("html", html)).pages[0].text).toBe("数列");
  });
  it("空内容报错", async () => {
    await expect(parseMaterial("text", Buffer.from(" \n"))).rejects.toThrow("没有找到文字");
  });
});

describe("识别类型", () => {
  it("按内容判断，不支持的类型给出提示", () => {
    expect(detectKind("改了名字.txt", makePdf(["a"]))).toBe("pdf");
    expect(detectKind("笔记.MD", Buffer.from("x"))).toBe("text");
    expect(() => detectKind("旧.doc", Buffer.from("x"))).toThrow("另存为 .docx");
    expect(() => detectKind("图.exe", Buffer.from("x"))).toThrow("只支持");
    expect(() => detectKind("假.pdf", Buffer.from("x"))).toThrow("损坏");
  });
});
