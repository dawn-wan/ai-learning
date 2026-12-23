import { lookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { Readable } from "node:stream";
import { AppError } from "./errors";

/** 内网、本机、链路本地、保留地址。 */
const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
/** IPv6 只放行公网单播地址，再排除能包住 IPv4 地址的过渡网段。 */
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
const transitionV6 = new BlockList();
for (const [net, prefix] of [
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
] as const) {
  transitionV6.addSubnet(net, prefix, "ipv6");
}

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !blocked.check(ip, "ipv4");
  if (family === 6) return publicV6.check(ip, "ipv6") && !transitionV6.check(ip, "ipv6");
  return false;
}

const denied = () => new AppError("不能访问内网或本机地址");

type Allowed = (ip: string) => boolean;

/** 在建立连接时检查解析出的地址，避免先查一次、连接时又解析成内网地址。 */
const checkedLookup = (allowed: Allowed): typeof lookup =>
  ((
    hostname: string,
    options: object,
    callback: (e: Error | null, address?: unknown, family?: number) => void,
  ) => {
    lookup(hostname, { ...options, all: true }, (e, list) => {
      if (e) return callback(e);
      if (!list.length || list.some((a) => !allowed(a.address))) return callback(denied());
      if ((options as { all?: boolean }).all) callback(null, list);
      else callback(null, list[0].address, list[0].family);
    });
  }) as never;

/** 只能访问公网地址的 fetch。地址由用户填写时必须用它。不跟随重定向。 */
export const publicFetch: typeof fetch = (input, init) =>
  checkedFetch(isPublicAddress, input, init);

export async function checkedFetch(
  allowed: Allowed,
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new AppError("网址必须以 http 开头");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !allowed(host)) throw denied();
  const body = req.body ? Buffer.from(await req.arrayBuffer()) : undefined;
  const headers = Object.fromEntries(req.headers);
  // 不支持压缩，省去解压炸弹的处理
  headers["accept-encoding"] = "identity";
  if (body) headers["content-length"] = String(body.length);
  return new Promise((resolve, reject) => {
    const r = (url.protocol === "https:" ? https : http).request(
      url,
      { method: req.method, headers, lookup: checkedLookup(allowed), signal: req.signal },
      (res) => {
        const h = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          for (const x of [v ?? []].flat()) h.append(k, x);
        }
        const status = res.statusCode ?? 502;
        const empty = [101, 204, 205, 304].includes(status);
        if (empty) res.resume();
        resolve(
          new Response(empty ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>), {
            status,
            headers: h,
          }),
        );
      },
    );
    r.on("error", reject);
    r.end(body);
  });
}

/** 下载用户给的网址，跟随重定向，每一跳都检查地址。 */
export async function download(
  address: string,
  opts: { maxBytes: number; timeoutMs: number },
): Promise<{ url: string; type: string; data: Buffer }> {
  const signal = AbortSignal.timeout(opts.timeoutMs);
  let url = address;
  try {
    for (let i = 0; i <= 5; i++) {
      const res = await publicFetch(url, {
        signal,
        headers: { accept: "text/html,application/pdf,text/plain;q=0.9,*/*;q=0.5" },
      });
      const next = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && next) {
        await res.body?.cancel();
        url = new URL(next, url).href;
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new AppError(`网页返回错误（${res.status}），可以打开后复制文字，用「粘贴文字」导入`);
      }
      const parts: Uint8Array[] = [];
      let size = 0;
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += part.length;
        if (size > opts.maxBytes) throw new AppError("内容太大，无法导入");
        parts.push(part);
      }
      return { url, type: res.headers.get("content-type") ?? "", data: Buffer.concat(parts) };
    }
    throw new AppError("网页重定向次数太多");
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (signal.aborted) throw new AppError("网页打开超时，请稍后重试");
    throw new AppError("打不开这个网址，请检查地址");
  }
}
