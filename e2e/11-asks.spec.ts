import { expect, test } from "@playwright/test";
import { ocrReady } from "../src/ocr/models";

const shot = async (page: import("@playwright/test").Page, name: string) => {
  if (!process.env.SHOT_DIR) return;
  await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true });
};

test("手动输入题目，看到分步解答，针对一步追问；无关内容不解答", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "解题" }).click();
  await page.getByLabel("题目", { exact: true }).fill("解方程 $2x+3=11$，我算出来是 7");
  await shot(page, "ask-form");
  await page.getByRole("button", { name: "开始解答" }).click();
  await expect(page).toHaveURL(/\/asks\/[\w-]+$/);
  const view = page.getByTestId("explanation");
  await expect(view.getByText("移项", { exact: false }).first()).toBeVisible({ timeout: 30_000 });
  await expect(view.getByText("两次独立解题结果一致")).toBeVisible();
  await shot(page, "ask-result");

  await view.getByRole("button", { name: "问这一步" }).first().click();
  const panel = page.getByRole("dialog", { name: "答疑" });
  await expect(panel.getByText("正在问：第 1 步 移项")).toBeVisible();
  await panel.getByRole("button", { name: "为什么要这样做？" }).click();
  await expect(panel.locator('[data-role="assistant"]')).toContainText("移项要变号");
  await expect(panel.getByRole("button", { name: "发送" })).toBeVisible();
  await shot(page, "ask-tutor");
  await page.reload();
  await page.getByRole("button", { name: "还有不懂的，问老师" }).click();
  await expect(panel.locator('[data-role="user"]')).toContainText("为什么要这样做？");
  await panel.getByRole("button", { name: "关闭答疑" }).click();

  // 改题目后重新解答，原来的题还在
  await page.getByRole("link", { name: "改题目" }).click();
  await expect(page.getByLabel("题目", { exact: true })).toHaveValue(/我算出来是 7/);
  await page.getByLabel("题目", { exact: true }).fill("给我讲个笑话");
  await page.getByRole("button", { name: "开始解答" }).click();
  await expect(page.getByText("这看起来不是学习问题")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "还有不懂的，问老师" })).toHaveCount(0);

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "删除" }).click();
  await expect(page).toHaveURL(/\/asks$/);
  await expect(page.getByRole("link", { name: /解方程/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /笑话/ })).toHaveCount(0);
});

test("拍照录入题目，核对后填入", async ({ page }) => {
  test.skip(!ocrReady(), "没有安装识别模型，运行 npm run ocr:install 后再测");
  await page.goto("/asks");
  const data = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 900;
    c.height = 220;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#111";
    g.font = "44px 'Microsoft YaHei', sans-serif";
    g.fillText("解方程：2x + 3 = 11", 40, 120);
    return c.toDataURL("image/png").split(",")[1];
  });
  await page
    .getByLabel("选择题目照片")
    .setInputFiles({ name: "q.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") });
  // 公式模型会把 11 写成「1 1」，显示效果一样
  await expect(page.getByLabel("识别结果")).toHaveValue(/3\s*=\s*1\s*1/, { timeout: 40_000 });
  await shot(page, "ask-photo");
  await page.getByLabel("识别结果").fill("解方程 2x+3=11");
  await page.getByRole("button", { name: "核对好了，填入题目" }).click();
  await expect(page.getByLabel("题目", { exact: true })).toHaveValue("解方程 2x+3=11");
});
