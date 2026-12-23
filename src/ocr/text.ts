import type { DocumentBlock } from "ppu-paddle-ocr";

/** 按阅读顺序拼成文字，公式放在 $ 之间。 */
export function blocksText(blocks: DocumentBlock[]): string {
  return blocks
    .map((b) => {
      if (b.type === "formula") return b.latex.trim() && `$${b.latex.trim()}$`;
      if (!("lines" in b)) return b.text;
      return b.lines
        .map((line) =>
          line
            .map((i) => (i.kind === "formula" ? `$${i.text.trim()}$` : i.text))
            .join(" ")
            .trim(),
        )
        .filter(Boolean)
        .join("\n");
    })
    .filter(Boolean)
    .join("\n")
    .replaceAll("\0", "");
}
