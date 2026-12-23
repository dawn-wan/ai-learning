import { AppError } from "@/lib/errors";
import { blocksText } from "./text";
import { MODELS, modelPath, ocrReady } from "./models";

type Service = import("ppu-paddle-ocr").PaddleOcrService;

const IDLE_MS = 5 * 60_000;
let service: Promise<Service> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<unknown> = Promise.resolve();

async function load(): Promise<Service> {
  const { PaddleOcrService } = await import("ppu-paddle-ocr");
  const s = new PaddleOcrService({
    model: Object.fromEntries(Object.entries(MODELS).map(([k, f]) => [k, modelPath(f)])),
    document: { enabled: true, tables: false },
    // 留出一半处理器给网页和其他任务；关掉内存池，占用从 2.4 GB 降到约 700 MB，速度基本不变
    session: { intraOpNumThreads: 4, enableCpuMemArena: false },
  });
  await s.initialize();
  return s;
}

async function release() {
  const current = service;
  service = null;
  await (await current?.catch(() => null))?.destroy();
}

/**
 * 识别一张图片，返回带 LaTeX 公式的文字。只在后台任务进程里用：
 * 模型占内存大，所以共用一份、一次只识别一张，空闲一段时间后释放。
 */
export function readImage(image: Buffer): Promise<string> {
  const run = async () => {
    if (!ocrReady()) throw new AppError("拍照答题还没有安装，请运行 npm run ocr:install");
    clearTimeout(timer);
    service ??= load();
    try {
      const s = await service;
      const data = image.buffer.slice(image.byteOffset, image.byteOffset + image.length);
      return blocksText((await s.recognizeDocument(data as ArrayBuffer)).blocks);
    } catch (e) {
      await release().catch(() => {});
      throw e;
    } finally {
      timer = setTimeout(() => (queue = queue.then(release).catch(() => {})), IDLE_MS);
      timer.unref();
    }
  };
  const result = queue.then(run);
  queue = result.catch(() => {});
  return result;
}
