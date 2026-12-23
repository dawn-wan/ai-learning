import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkedFetch, download, isPublicAddress, publicFetch } from "./public-fetch";

describe("公网地址判断", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "64:ff9b::7f00:1",
    "2002:7f00:1::",
    "localhost",
    "",
  ])("%s 不是公网", (ip) => expect(isPublicAddress(ip)).toBe(false));
  it.each(["8.8.8.8", "172.32.0.1", "2606:4700::1111"])("%s 是公网", (ip) =>
    expect(isPublicAddress(ip)).toBe(true),
  );
});

describe("受限请求", () => {
  let hits = 0;
  const server = http.createServer(async (req, res) => {
    hits++;
    if (req.url === "/echo") {
      let body = "";
      for await (const c of req) body += c;
      res.writeHead(201, { "x-got": String(req.headers["x-key"]) });
      res.write(body);
      return setTimeout(() => res.end("尾"), 30);
    }
    if (req.url === "/go") return res.writeHead(302, { location: "/" }).end();
    res.end("内部数据");
  });
  let port: number;
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => void server.close());

  it.each(["127.0.0.1", "localhost", "[::1]", "2130706433", "0x7f.1", "127.1"])(
    "不能通过 %s 访问本机",
    async (host) => {
      await expect(publicFetch(`http://${host}:${port}/`)).rejects.toThrow("不能访问内网");
      await expect(
        download(`http://${host}:${port}/`, { maxBytes: 1000, timeoutMs: 5000 }),
      ).rejects.toThrow("不能访问内网");
      expect(hits).toBe(0);
    },
  );
  it("放行的地址和普通 fetch 一样：方法、头、正文、流式返回；不跟随重定向；可以中断", async () => {
    const any = () => true;
    const r = await checkedFetch(any, `http://localhost:${port}/echo`, {
      method: "POST",
      headers: { "x-key": "k" },
      body: "正文",
    });
    expect([r.status, r.headers.get("x-got")]).toEqual([201, "k"]);
    const parts: string[] = [];
    const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
    for (let p = await reader.read(); !p.done; p = await reader.read()) parts.push(p.value);
    expect(parts).toEqual(["正文", "尾"]);
    expect((await checkedFetch(any, `http://127.0.0.1:${port}/go`)).status).toBe(302);
    await expect(
      checkedFetch(any, `http://127.0.0.1:${port}/`, { signal: AbortSignal.abort() }),
    ).rejects.toThrow();
  });
  it("只允许 http 和 https", async () => {
    await expect(publicFetch("file:///etc/passwd")).rejects.toThrow("http");
  });
});
