import { describe, expect, it } from "vitest";
import { blocksText } from "@/ocr/text";
import { checkPhoto, jpegSize } from "./image";

/** 只有文件头的 JPEG：APP0 段 + 帧头 */
const jpeg = (width: number, height: number) => {
  const b = Buffer.alloc(40);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0, 6, 1, 2, 3, 4, 0xff, 0xc0, 0, 17, 8]);
  b.writeUInt16BE(height, 15);
  b.writeUInt16BE(width, 17);
  return b;
};

describe("照片检查", () => {
  it("读出尺寸", () => expect(jpegSize(jpeg(640, 480))).toEqual({ width: 640, height: 480 }));
  it("拒绝不是 JPEG、尺寸过大和截断的文件", () => {
    expect(() => checkPhoto(jpeg(640, 480))).not.toThrow();
    expect(() => checkPhoto(Buffer.from("<svg/>"))).toThrow("格式不支持");
    expect(() => checkPhoto(Buffer.from([0xff, 0xd8, 0xff]))).toThrow("格式不支持");
    expect(() => checkPhoto(jpeg(60000, 60000))).toThrow("尺寸不正确");
    expect(() => checkPhoto(jpeg(0, 10))).toThrow("尺寸不正确");
    expect(() => checkPhoto(Buffer.alloc(9 * 1024 * 1024))).toThrow("不能超过");
  });
});

describe("识别结果拼成文字", () => {
  const base = { label: "text", box: { x: 0, y: 0, width: 1, height: 1 } } as const;
  const item = (kind: "text" | "formula", text: string) => ({ kind, text }) as never;
  it("公式放进 $，每行单独一行", () => {
    expect(
      blocksText([
        {
          ...base,
          type: "text",
          text: "",
          lines: [[item("text", "解："), item("formula", "x=1 ")], [item("text", "答")]],
        },
        { ...base, type: "formula", text: "y=2", latex: "y=2", confidence: 1 },
      ]),
    ).toBe("解： $x=1$\n答\n$y=2$");
  });
});
