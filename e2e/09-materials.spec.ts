import { expect, test, type Page } from "@playwright/test";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
};

/** 用浏览器打印出一份真的 PDF。 */
async function makePdf(page: Page, body: string) {
  await page.setContent(`<html><body style="font-family:sans-serif">${body}</body></html>`);
  return page.pdf({ format: "A4" });
}

test("导入 PDF 后，新生成的课程和题目标注出处页码", async ({ page, context }) => {
  const maker = await context.newPage();
  const pdf = await makePdf(
    maker,
    `<h1>封面</h1><p style="break-before:page">这一页讲函数的概念，以及一次函数、二次函数、指数函数、数列、向量、三角函数的定义、性质和基本用法。</p>`,
  );
  const scan = await makePdf(maker, `<div style="width:300px;height:300px;background:#ccc"></div>`);
  await maker.close();

  await page.goto("/goals");
  await page.getByRole("link", { name: /高考数学/ }).click();
  await page.waitForURL(/\/goals\/[\w-]+$/);
  const goalUrl = page.url();
  await page.getByRole("link", { name: "资料", exact: true }).click();
  await expect(page.getByText("还没有资料")).toBeVisible();
  await page
    .getByLabel("文件")
    .setInputFiles({ name: "数学讲义.pdf", mimeType: "application/pdf", buffer: pdf });
  await page.getByRole("button", { name: "导入", exact: true }).click();
  const link = page.getByRole("link", { name: "数学讲义" });
  await expect(link).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/2 页 · [1-9]\d* 字/)).toBeVisible();

  // 扫描版给出明确提示
  await page
    .getByLabel("文件")
    .setInputFiles({ name: "扫描件.pdf", mimeType: "application/pdf", buffer: scan });
  await page.getByRole("button", { name: "导入", exact: true }).click();
  await expect(page.getByText(/扫描版，里面只有图片/).first()).toBeVisible({ timeout: 20_000 });
  await shot(page, "materials");

  // 这一课还没有生成过，会用到资料
  await page.goto(goalUrl);
  await page.locator('a[href^="/lessons/"]', { hasText: "数列的概念" }).click();
  await page.waitForURL(/\/lessons\//);
  const refs = page.getByTestId("refs").first();
  await expect(refs).toContainText("数学讲义 第 2 页", { timeout: 40_000 });
  await shot(page, "lesson-refs");
  await refs.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/materials\/[\w-]+#p2$/);
  await expect(page.locator("#p2")).toContainText("这一页讲函数的概念");
  await shot(page, "material");
});
