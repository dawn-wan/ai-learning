import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db";
import { users } from "@/db/schema";
import { createProvider, listAvailableModels } from "@/features/llm-settings/service";
import { createTestUser } from "@/test-utils";

let server: Server;
let base = "";
let reply: { status: number; body?: unknown; location?: string };
let seen: IncomingMessage[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push(req);
    res.writeHead(reply.status, {
      "content-type": "application/json",
      ...(reply.location ? { location: reply.location } : {}),
    });
    res.end(typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body ?? {}));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
beforeEach(() => void (seen = []));
afterAll(async () => {
  server.closeAllConnections();
  server.close();
  await closeDb();
});

async function list(protocol: "openai" | "anthropic" | "google" = "openai", baseUrl = base) {
  const userId = await createTestUser("admin");
  const { id } = await createProvider(userId, {
    name: "x",
    protocol,
    baseUrl,
    apiKey: "sk-secret-key-9876",
    enabled: true,
  });
  return { userId, id, get: () => listAvailableModels(userId, id) };
}

describe("获取模型列表", () => {
  it("OpenAI 兼容：去重、排序，按名称认出向量模型", async () => {
    reply = {
      status: 200,
      body: {
        data: ["qwen-max", "bge-m3", "chat", "chat", "text-embedding-3"].map((id) => ({ id })),
      },
    };
    expect(await (await list("openai", `${base}/`)).get()).toEqual([
      { id: "bge-m3", embedding: true },
      { id: "chat", embedding: false },
      { id: "qwen-max", embedding: false },
      { id: "text-embedding-3", embedding: true },
    ]);
    expect(seen[0].url).toBe("/v1/models");
    expect(seen[0].headers.authorization).toBe("Bearer sk-secret-key-9876");
  });

  it("Anthropic 和 Google 用各自的地址参数和 Key 写法", async () => {
    reply = { status: 200, body: { data: [{ id: "claude-x", display_name: "X" }] } };
    expect(await (await list("anthropic")).get()).toEqual([{ id: "claude-x", embedding: false }]);
    expect(seen[0].headers["x-api-key"]).toBe("sk-secret-key-9876");

    reply = {
      status: 200,
      body: {
        models: [
          { name: "models/gemini-x", supportedGenerationMethods: ["generateContent"] },
          { name: "models/vec", supportedGenerationMethods: ["embedContent"] },
          { name: "models/image", supportedGenerationMethods: ["predict"] },
        ],
      },
    };
    expect(await (await list("google")).get()).toEqual([
      { id: "gemini-x", embedding: false },
      { id: "vec", embedding: true },
    ]);
    // Key 不能出现在网址里
    expect(seen[1].url).not.toContain("secret");
    expect(seen[1].headers["x-goog-api-key"]).toBe("sk-secret-key-9876");
  });

  it("Key 不对、没有这个接口、返回的不是列表、连不上时给出可读的提示", async () => {
    const { get } = await list();
    reply = { status: 401 };
    await expect(get()).rejects.toThrow("Key 无效");
    reply = { status: 404 };
    await expect(get()).rejects.toThrow("没有返回模型列表");
    reply = { status: 200, body: "<html>" };
    await expect(get()).rejects.toThrow("没有返回模型列表");
    await expect((await list("openai", "http://127.0.0.1:9/v1")).get()).rejects.toThrow("连不上");
  });

  it("不跟随重定向，Key 不会被带到别的地址", async () => {
    reply = { status: 302, location: `${base}/elsewhere` };
    await expect((await list("anthropic")).get()).rejects.toThrow("没有返回模型列表");
    expect(seen).toHaveLength(1);
  });

  it("普通用户的请求到不了内网", async () => {
    reply = { status: 200, body: { data: [] } };
    const { userId, get } = await list();
    await getDb().update(users).set({ role: "user" }).where(eq(users.id, userId));
    await expect(get()).rejects.toThrow("内网");
    expect(seen).toHaveLength(0);
  });
});
