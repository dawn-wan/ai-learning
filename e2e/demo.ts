import { expect, type Page } from "@playwright/test";

/** 演示题都是「ax+b=c」，直接算出正确选项。 */
export async function answerDemo(page: Page, correct: boolean) {
  const text = await page.locator("form").innerText();
  const stem = await page.locator(".prose-ai annotation").first().textContent();
  const m = /(\d+)x\+(\d+)=(\d+)/.exec(stem ?? "");
  expect(m, text).toBeTruthy();
  const x = (Number(m![3]) - Number(m![2])) / Number(m![1]);
  const options = page.locator("fieldset label");
  for (let i = 0; i < (await options.count()); i++) {
    const tex = await options.nth(i).locator("annotation").textContent();
    if ((tex === `x=${x}`) === correct) {
      await options.nth(i).getByRole("radio").check();
      break;
    }
  }
  await page.getByRole("button", { name: "提交", exact: true }).click();
  await expect(page.getByTestId("question-result")).toBeVisible();
}
