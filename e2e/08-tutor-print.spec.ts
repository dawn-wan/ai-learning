import { expect, test, type Page } from "@playwright/test";
import { answerDemo } from "./demo";

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
};
const pdf = async (page: Page, name: string) => {
  const path = process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/${name}.pdf` : undefined;
  const file = await page.pdf({ path, preferCSSPageSize: true });
  expect(file.subarray(0, 5).toString()).toBe("%PDF-");
};

test("课程里针对一段提问，历史会保留", async ({ page }) => {
  await page.goto("/goals");
  await page.getByRole("link", { name: /高考数学/ }).click();
  await page.locator('a[href^="/lessons/"]').first().click();
  await page.getByRole("button", { name: "问老师" }).first().click();
  const panel = page.getByRole("dialog", { name: "答疑" });
  await expect(panel.getByText(/^正在问：/)).toBeVisible();
  await panel.getByLabel("问题").fill("这里没看懂");
  await panel.getByLabel("问题").press("Enter");
  await expect(panel.locator('[data-role="assistant"]').last()).toContainText("你问的是");
  await expect(panel.getByRole("button", { name: "发送" })).toBeVisible();
  await shot(page, "tutor-lesson");
  await panel.getByRole("button", { name: "关闭答疑" }).click();
  await expect(panel).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "问老师" }).first().click();
  await expect(panel.locator('[data-role="user"]').last()).toContainText("这里没看懂");
});

test("做题时提问计入提示；提交后能完整讲解、加入错题本", async ({ page }) => {
  await page.goto("/goals");
  await page.getByRole("link", { name: /高考数学/ }).click();
  await page.locator('a[href^="/lessons/"]').first().click();
  await page.getByRole("button", { name: "问老师" }).first().click();
  const panel = page.getByRole("dialog", { name: "答疑" });
  await panel.getByRole("button", { name: /就这个出 \d+ 道题/ }).click();
  await page.waitForURL(/\/practice\//);
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: "问老师" }).click({ timeout: 40_000 });
  await expect(panel.getByText("每问一次等于看一条提示")).toBeVisible();
  await panel.getByRole("button", { name: "我该从哪里入手？" }).click();
  await expect(panel.locator('[data-role="assistant"]')).toContainText("先看等号左边");
  await expect(panel.getByRole("button", { name: "发送" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "加入错题本" })).toHaveCount(0);
  await shot(page, "tutor-question");
  await panel.getByRole("button", { name: "关闭答疑" }).click();
  await answerDemo(page, true);
  await page.getByRole("button", { name: "问老师" }).click();
  await panel.getByRole("button", { name: "加入错题本" }).click();
  await expect(panel.getByRole("button", { name: "已加入错题本" })).toBeVisible();
  await page.goto("/mistakes");
  await expect(page.getByText("你自己加入的题").first()).toBeVisible();
});

test("导出试卷和错题本，可以不带答案", async ({ page }) => {
  await page.goto("/exams");
  await page.locator('a[href$="/report"]').first().click();
  await page.getByRole("link", { name: "导出试卷" }).click();
  await page.waitForURL(/\/print\/exams\//);
  await expect(page.getByTestId("sheet-question")).toHaveCount(5);
  await expect(page.getByTestId("sheet-answers")).toBeVisible();
  await pdf(page, "exam-answers");
  await page.getByLabel("附答案和解析").uncheck();
  await expect(page.getByTestId("sheet-answers")).toHaveCount(0);
  await expect(page.getByText("答案：")).toHaveCount(0);
  await pdf(page, "exam-blank");
  // 选项和导航不会印出来
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "打印或存为 PDF" })).toBeHidden();
  await expect(page.getByRole("link", { name: "错题本" })).toBeHidden();
  await page.emulateMedia({ media: null });

  await page.goto("/mistakes");
  await page.getByRole("link", { name: "导出", exact: true }).click();
  await expect(page.getByTestId("sheet-question").first()).toBeVisible();
  await expect(page.getByText("我的作答：").first()).toBeVisible();
  await pdf(page, "mistakes");
});
