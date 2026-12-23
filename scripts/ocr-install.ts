import { mkdir, rename, rm, stat } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { modelPath, OCR_FILES, sha256 } from "../src/ocr/models";

/** 下载拍照答题用的识别模型，只需要运行一次。已经下载好的会跳过。 */
const BASE = "https://github.com/PT-Perkasa-Pilar-Utama/ppu-paddle-ocr-models/raw/main";
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

const sizeOf = (path: string) =>
  stat(path).then(
    (s) => s.size,
    () => 0,
  );

/** 中断后从断开的地方继续。 */
async function install(file: (typeof OCR_FILES)[number]) {
  const path = modelPath(file);
  if ((await sizeOf(path)) === file.size && (await sha256(path)) === file.sha256) {
    console.log(`已有 ${file.path}`);
    return;
  }
  await mkdir(dirname(path), { recursive: true });
  const partial = `${path}.partial`;
  for (let attempt = 1; ; attempt++) {
    try {
      const done = await sizeOf(partial);
      if (done < file.size) {
        const res = await fetch(`${BASE}/${file.path}`, {
          headers: done ? { range: `bytes=${done}-` } : {},
          signal: AbortSignal.timeout(30 * 60_000),
        });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        await pipeline(
          Readable.fromWeb(res.body as never),
          // 服务器不支持续传时会返回整个文件
          createWriteStream(partial, { flags: res.status === 206 ? "a" : "w" }),
        );
      }
      if ((await sha256(partial)) !== file.sha256) {
        await rm(partial, { force: true });
        throw new Error("文件校验不通过");
      }
      await rename(partial, path);
      console.log(`完成 ${file.path}`);
      return;
    } catch (e) {
      if (attempt === 5) throw new Error(`下载 ${file.path} 失败：${(e as Error).message}`);
      console.log(`重试 ${file.path}（${(e as Error).message}）`);
    }
  }
}

console.log(
  `从 GitHub 下载 ${OCR_FILES.length} 个文件，共 ${mb(OCR_FILES.reduce((n, f) => n + f.size, 0))}，保存到 models/`,
);
const queue = [...OCR_FILES];
// 两个一起下，避免占满网络
const results = await Promise.allSettled(
  [0, 1].map(async () => {
    for (let f = queue.shift(); f; f = queue.shift()) await install(f);
  }),
);
const failed = results.filter((r) => r.status === "rejected");
if (failed.length) {
  failed.forEach((r) => console.error((r.reason as Error).message));
  console.error("可以重新运行 npm run ocr:install，会从断开的地方继续");
  process.exit(1);
}
console.log("拍照答题已可用，重启 npm run dev 后生效");
