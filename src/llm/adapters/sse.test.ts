import { describe, expect, it } from "vitest";
import { splitDataLines } from "./sse";

const run = (parts: string[], type = "text/event-stream") => {
  const bytes = parts.map((p) => new TextEncoder().encode(p));
  const body = new ReadableStream({
    start(c) {
      for (const b of bytes) c.enqueue(b);
      c.close();
    },
  });
  return splitDataLines(new Response(body, { headers: { "content-type": type } })).text();
};
const events = (text: string) => text.split(/\n\n+/).filter((e) => e.trim());

describe("流式消息之间少了空行", () => {
  it("补上空行，标准格式不受影响，断在行中间也能处理", async () => {
    const expected = ['data: {"a":1}', 'data: {"b":"data: x"}', "data: [DONE]"];
    for (const parts of [
      ['data: {"a":1}\ndata: {"b":"data: x"}\n\ndata: [DONE]\n\n'],
      ['data: {"a":1}\n\ndata: {"b":"data: x"}\n\ndata: [DONE]'],
      ['data: {"a"', ":1}\nda", 'ta: {"b":"', 'data: x"}\n', "\ndata: [DONE]\n\n"],
    ]) {
      expect(events(await run(parts)).map((e) => e.trim())).toEqual(expected);
    }
  });

  it("不是流式返回时原样返回", async () => {
    expect(await run(["data: 1\ndata: 2"], "application/json")).toBe("data: 1\ndata: 2");
  });
});
