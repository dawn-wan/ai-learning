import { AppError } from "./errors";

type Bucket = { count: number; resetAt: number };

// 网页只有一个进程，计数放内存即可。Next 会把接口打成多份模块，所以挂在 globalThis 上共用
const store = globalThis as { __rateLimit?: Map<string, Bucket> };
const buckets = (store.__rateLimit ??= new Map());

/** 窗口期内超过次数就报错。 */
export function rateLimit(key: string, max: number, windowMs: number, now = Date.now()) {
  const old = buckets.get(key);
  const b = old && old.resetAt > now ? old : { count: 0, resetAt: now + windowMs };
  b.count++;
  buckets.set(key, b);
  if (buckets.size > 10_000) {
    for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
  }
  if (b.count > max) {
    const seconds = Math.ceil((b.resetAt - now) / 1000);
    const wait = seconds > 90 ? `${Math.ceil(seconds / 60)} 分钟` : `${seconds} 秒`;
    throw new AppError(`操作太频繁，请 ${wait}后再试`, 429, "rate_limited");
  }
}

export const clearRateLimit = (key: string) => void buckets.delete(key);
