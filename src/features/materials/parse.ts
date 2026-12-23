import { inflateRawSync } from "node:zlib";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { AppError } from "@/lib/errors";
import type { MaterialKind } from "./types";

export type ParsedPage = { page: number | null; text: string };
export type Parsed = { pages: ParsedPage[]; pageCount: number | null; note: string };

const MAX_PAGES = 1500;
const MAX_CHARS = 3_000_000;
const MAX_XML = 100 * 1024 * 1024;

export async function parseMaterial(
  kind: MaterialKind,
  data: Buffer,
  contentType = "",
): Promise<Parsed> {
  const r = await parsers[kind](data, contentType);
  const pages = r.pages
    // 数据库的文本不能含 \0
    .map((p) => ({ ...p, text: p.text.replaceAll("\0", "").trim() }))
    .filter((p) => p.text);
  if (!pages.length) throw new AppError("没有找到文字内容");
  if (pages.reduce((n, p) => n + p.text.length, 0) > MAX_CHARS) {
    throw new AppError("文字超过 300 万字，请拆开后分别导入");
  }
  return { ...r, pages };
}

const parsers: Record<MaterialKind, (data: Buffer, type: string) => Promise<Parsed> | Parsed> = {
  pdf: parsePdf,
  docx: parseDocx,
  html: (data, type) => plain(htmlToText(decode(data, type))),
  text: (data, type) => plain(decode(data, type)),
};

const plain = (text: string): Parsed => ({
  pages: [{ page: null, text }],
  pageCount: null,
  note: "",
});

// ── PDF ──────────────────────────────────────────────────

/** 字体缺少编码信息时，提取出来的是乱码 */
function readable(text: string): boolean {
  const chars = [...text.replace(/\s/g, "")];
  const bad = chars.filter((c) => /[\p{Co}\p{Cn}\p{Cc}\uFFFD]/u.test(c)).length;
  return chars.length > 0 && bad / chars.length < 0.2;
}

async function parsePdf(data: Buffer): Promise<Parsed> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  let texts: string[];
  try {
    const pdf = await getDocumentProxy(new Uint8Array(data));
    try {
      if (pdf.numPages > MAX_PAGES) {
        throw new AppError(`超过 ${MAX_PAGES} 页，请拆开后分别导入`);
      }
      texts = (await extractText(pdf, { mergePages: false })).text;
    } finally {
      await pdf.loadingTask.destroy();
    }
  } catch (e) {
    if (e instanceof AppError) throw e;
    if ((e as Error).name === "PasswordException") {
      throw new AppError("这个 PDF 有密码，请去掉密码后再导入");
    }
    throw new AppError("PDF 文件损坏或格式不支持");
  }
  const pages = texts.map((text, i) => ({ page: i + 1, text }));
  const usable = pages.filter((p) => readable(p.text));
  const total = usable.reduce((n, p) => n + p.text.replace(/\s/g, "").length, 0);
  // 扫描件往往还带着几个页码或水印文字
  if (total < pages.length * 5) {
    throw new AppError(
      pages.some((p) => p.text.trim() && !readable(p.text))
        ? "这个 PDF 的文字提取出来是乱码，请换一个版本，或复制文字后用「粘贴文字」导入"
        : "这个 PDF 是扫描版，里面只有图片、没有文字，暂不支持。请换成可以选中文字的版本",
    );
  }
  const skipped = pages.filter((p) => !usable.includes(p)).map((p) => p.page);
  return {
    pages: usable,
    pageCount: pages.length,
    note: skipped.length
      ? `有 ${skipped.length} 页没有可用的文字，已跳过：第 ${skipped.slice(0, 20).join("、")}${skipped.length > 20 ? " 等" : ""}页`
      : "",
  };
}

// ── Word ─────────────────────────────────────────────────

/** 从 ZIP 里取一个文件。docx 就是 ZIP，只需要其中一个 XML。 */
export function readZipEntry(data: Buffer, name: string): Buffer | null {
  const EOCD = 0x06054b50;
  let end = data.length - 22;
  while (end >= 0 && data.readUInt32LE(end) !== EOCD) end--;
  if (end < 0) return null;
  let at = data.readUInt32LE(end + 16);
  for (let i = data.readUInt16LE(end + 10); i > 0; i--) {
    if (data.readUInt32LE(at) !== 0x02014b50) return null;
    const method = data.readUInt16LE(at + 10);
    const size = data.readUInt32LE(at + 20);
    const nameLength = data.readUInt16LE(at + 28);
    const local = data.readUInt32LE(at + 42);
    if (data.toString("utf8", at + 46, at + 46 + nameLength) === name) {
      const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
      const body = data.subarray(start, start + size);
      if (method === 0) return body;
      // 限制解压后的大小，防止压缩炸弹
      return method === 8 ? inflateRawSync(body, { maxOutputLength: MAX_XML }) : null;
    }
    at += 46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : null;
    if (code !== null) return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    return ENTITIES[name] ?? all;
  });

function parseDocx(data: Buffer): Parsed {
  let xml: string | undefined;
  try {
    xml = readZipEntry(data, "word/document.xml")?.toString("utf8");
  } catch {
    // 下面统一提示
  }
  if (!xml) throw new AppError("Word 文件损坏或格式不支持，只支持 .docx");
  // Word 保存时会记下分页位置；没有记录时不标页码
  const paged = xml.includes("<w:lastRenderedPageBreak");
  const texts = [""];
  const append = (s: string) => {
    texts[texts.length - 1] += s;
  };
  for (const m of xml.matchAll(
    /<(?:w|m):t(?:\s[^>]*)?>([^<]*)<\/(?:w|m):t>|<w:(tab|br|cr)\b[^>]*>|<\/w:(p|tc)>|<w:lastRenderedPageBreak\b/g,
  )) {
    if (m[1] !== undefined) append(unescapeXml(m[1]));
    else if (m[2]) append(m[2] === "tab" ? " " : "\n");
    else if (m[3]) append(m[3] === "p" ? "\n" : " ");
    else texts.push("");
  }
  return {
    pages: texts.map((text, i) => ({ page: paged ? i + 1 : null, text })),
    pageCount: paged ? texts.length : null,
    note: "",
  };
}

// ── 网页和文本 ───────────────────────────────────────────

function decode(data: Buffer, contentType: string): string {
  const declared =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]+charset=["']?([\w-]+)/i.exec(data.toString("latin1", 0, 2048))?.[1];
  // 没有声明编码时先按 UTF-8 试，不行就是国标编码
  for (const [name, fatal] of [
    [declared, true],
    ["utf-8", true],
    ["gb18030", false],
  ] as const) {
    if (!name) continue;
    try {
      return new TextDecoder(name, { fatal }).decode(data);
    } catch {
      // 换下一种
    }
  }
  return "";
}

type Node = DefaultTreeAdapterTypes.ChildNode;
const SKIP = new Set(
  "head script style noscript template svg nav header footer aside form button iframe".split(" "),
);
const INLINE = new Set(
  "a abbr b bdi cite code em font i kbd label mark q s small span strong sub sup u var".split(" "),
);

export function htmlToText(html: string): string {
  const main: Node[] = [];
  const find = (nodes: Node[], tags: string[]): void => {
    for (const n of nodes) {
      if (!("tagName" in n)) continue;
      if (tags.includes(n.tagName)) main.push(n);
      else find(n.childNodes, tags);
    }
  };
  const root = parse(html).childNodes;
  find(root, ["main", "article"]);
  const text = (nodes: Node[]): string =>
    nodes
      .map((n) => {
        if (n.nodeName === "#text" && "value" in n) return n.value.replace(/\s+/g, " ");
        if (!("tagName" in n) || SKIP.has(n.tagName)) return "";
        if (n.tagName === "br") return "\n";
        const inner = text(n.childNodes);
        return INLINE.has(n.tagName) ? inner : `\n${inner}\n`;
      })
      .join("");
  const clean = (s: string) =>
    s
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .join("\n");
  const body = clean(text(main));
  // 有些网页的 article 只是一小段摘要
  return body.length >= 200 ? body : clean(text(root));
}
