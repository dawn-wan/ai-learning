import { expect, type Page } from "@playwright/test";

/** 登录状态保存在这里，供后面的测试使用 */
export const AUTH_FILE = "test-results/auth.json";
/** 只用于测试库的账号 */
export const ADMIN = { username: "admin", password: "e2e-password" };

export async function login(page: Page, user: { username: string; password: string }) {
  await page.getByLabel("用户名").fill(user.username);
  await page.getByLabel("密码", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "登录" }).click();
}

/** 演示题都是「ax+b=c」，直接算出并选中正确（或错误）的选项。 */
export async function pickDemo(page: Page, correct: boolean) {
  const stem = await page.locator(".prose-ai annotation").first().textContent();
  const m = /(\d+)x\+(\d+)=(\d+)/.exec(stem ?? "");
  expect(m, stem ?? "没有题干").toBeTruthy();
  const x = (Number(m![3]) - Number(m![2])) / Number(m![1]);
  const options = page.locator("fieldset label");
  for (let i = 0; i < (await options.count()); i++) {
    const tex = await options.nth(i).locator("annotation").textContent();
    if ((tex === `x=${x}`) === correct) {
      await options.nth(i).getByRole("radio").check();
      break;
    }
  }
}

export async function answerDemo(page: Page, correct: boolean) {
  await pickDemo(page, correct);
  await page.getByRole("button", { name: "提交", exact: true }).click();
  await expect(page.getByTestId("question-result")).toBeVisible();
}
