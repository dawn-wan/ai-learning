import { expect, test } from "@playwright/test";
import { answerDemo } from "./demo";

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
