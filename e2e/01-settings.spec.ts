import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";

test("启用演示模型、添加真实厂商、设置预算", async ({ page }) => {
  await page.goto("/settings/models");
  await page.getByRole("button", { name: "先用演示模型体验" }).click();
  await page.getByRole("button", { name: "测试连接" }).click();
  await expect(page.getByText("连接正常")).toBeVisible();

  await page.getByRole("button", { name: "添加厂商" }).click();
  await page.getByLabel("厂商", { exact: true }).selectOption({ label: "其他（OpenAI 兼容）" });
  await page.getByLabel("名称").fill("连不上的厂商");
  await page.getByLabel("接口地址").fill("http://127.0.0.1:9/v1");
  await page.getByLabel("API Key").fill("sk-test-secret-value-4321");
  await page.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("Key 末 4 位 4321")).toBeVisible();
  expect(await page.content()).not.toContain("test-secret");

  await page.getByRole("button", { name: "添加模型" }).click();
  // 获取不到列表时，照样可以手动填写
  await expect(page.getByText("没能自动获取模型")).toBeVisible();
  await page.getByLabel("模型 ID").fill("some-model");
  await page.getByRole("button", { name: "添加并测试" }).click();
  await expect(page.getByText("没能自动获取模型")).toHaveCount(0);
  await expect(page.getByText("连不上模型服务")).toBeVisible();
  // 已有默认模型时，新加的模型不会顶替它
  await expect(page.getByLabel("默认模型：首选").locator("option:checked")).toHaveText(
    "演示模型 / demo",
  );

  await page.goto("/settings/usage");
  await page.getByLabel("每日上限").fill("5");
  await page.getByRole("button", { name: "保存预算" }).click();
  await expect(page.getByRole("progressbar", { name: "预算使用" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("每日上限")).toHaveValue("5");
});

test("添加模型时自动获取列表，筛选后点选", async ({ page }) => {
  // 假的厂商：能列出模型，但不接受对话请求
  const server = createServer((req, res) => {
    const listing = req.url === "/v1/models";
    res.writeHead(listing ? 200 : 401, { "content-type": "application/json" });
    const ids = ["chat-fast", "chat-pro", "text-embedding-v4"];
    res.end(JSON.stringify(listing ? { data: ids.map((id) => ({ id })) } : {}));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    await page.goto("/settings/models");
    await page.getByRole("button", { name: "添加厂商" }).click();
    await page.getByLabel("厂商", { exact: true }).selectOption({ label: "其他（OpenAI 兼容）" });
    await page.getByLabel("名称").fill("能列出模型的厂商");
    const { port } = server.address() as AddressInfo;
    await page.getByLabel("接口地址").fill(`http://127.0.0.1:${port}/v1`);
    await page.getByRole("button", { name: "保存" }).click();
    await expect(page.getByRole("heading", { name: "能列出模型的厂商" })).toBeVisible();
    await page.getByRole("button", { name: "添加模型" }).last().click();

    const options = page.getByRole("list", { name: "可选模型" }).getByRole("button");
    await expect(options).toHaveText(["chat-fast", "chat-pro", "text-embedding-v4"]);
    if (process.env.SHOT_DIR) {
      await page.screenshot({ path: `${process.env.SHOT_DIR}/models.png`, fullPage: true });
    }
    await options.last().click();
    await expect(page.getByLabel("这是向量模型")).toBeChecked();
    await page.getByLabel("模型 ID").fill("PRO");
    await expect(options).toHaveText(["chat-pro"]);
    await options.click();
    await expect(page.getByLabel("模型 ID")).toHaveValue("chat-pro");
    await expect(page.getByLabel("这是向量模型")).not.toBeChecked();
    await page.getByRole("button", { name: "添加并测试" }).click();
    await expect(page.getByText("Key 无效")).toBeVisible();
    await expect(page.getByLabel("模型 ID")).toHaveCount(0);

    await page.getByRole("button", { name: "添加模型" }).last().click();
    await expect(page.getByRole("button", { name: "chat-pro（已添加）" })).toBeDisabled();
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
