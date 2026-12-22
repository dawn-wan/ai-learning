import { expect, test, type Page } from "@playwright/test";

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

test("做错 → 看到错因 → 修改 → 强化 → 攻克", async ({ page }) => {
  await page.goto("/goals");
  await page.getByRole("link", { name: /高考数学/ }).click();
  await page.getByRole("link", { name: "专项练习" }).click();
  await page.getByRole("checkbox", { name: "等比数列" }).check();
  await page.getByLabel("题数").fill("1");
  await page.getByRole("button", { name: "开始练习" }).click();
  await expect(page.getByText("单选题")).toBeVisible({ timeout: 30_000 });
  await answerDemo(page, false);
  await expect(page.getByTestId("cause")).toContainText("根据你选的选项");

  await page.goto("/mistakes");
  await page.getByLabel("知识点").selectOption({ label: "等比数列（1）" });
  await expect(page).toHaveURL(/kpId=/);
  const item = page.getByRole("main").getByRole("listitem").filter({ hasText: "等比数列" });
  await item.getByRole("button", { name: "修改错因" }).click();
  await item.getByLabel("错因").selectOption({ label: "审题失误" });
  await item.getByRole("button", { name: "保存" }).click();
  await expect(item.getByText("你修改过")).toBeVisible();

  for (const count of [2, 1, 1]) {
    await item.getByRole("button", { name: "强化这道题" }).click();
    await page.waitForURL(/\/practice\//);
    await expect(page.getByText("单选题")).toBeVisible({ timeout: 30_000 });
    for (let i = 0; i < count; i++) {
      await answerDemo(page, true);
      if (i < count - 1) await page.getByRole("button", { name: "下一题" }).click();
    }
    await page.getByRole("button", { name: "结束并查看结果" }).click();
    await expect(page.getByText("100%")).toBeVisible();
    await page.goto("/mistakes");
  }
  await expect(item.getByText("已攻克")).toBeVisible();
});
