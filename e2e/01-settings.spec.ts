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
  await page.getByLabel("模型 ID").fill("some-model");
  await page.getByRole("button", { name: "添加并测试" }).click();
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
