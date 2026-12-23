import { expect, test } from "@playwright/test";

test("首页按今日任务学习", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("已经连续学习 1 天")).toBeVisible();
  await expect(page.getByText(/距离考试/)).toBeVisible();
  const replan = async () => {
    const done = page.waitForResponse((r) => r.url().endsWith("/plan"));
    await page.getByRole("button", { name: "重新安排" }).click();
    await done;
    await expect(page.getByRole("button", { name: "重新安排" })).toBeEnabled();
  };
  // 计划是当天第一次打开首页时排好的，之后做错的题在重新安排时加入
  await replan();
  const task = page.getByRole("listitem").filter({ hasText: "还没攻克" }).first();
  await expect(task).toContainText("之前做错、还没攻克");
  await task.getByRole("button", { name: "开始" }).click();
  await expect(page.getByRole("heading", { name: /错题强化/ })).toBeVisible();
  await page.goto("/");
  await expect(task.getByRole("button", { name: "继续" })).toBeVisible();
  await replan();
  await expect(task.getByRole("button", { name: "继续" })).toBeVisible();
});

test("摸底测试：跳过不会的题，看到各模块结果", async ({ page }) => {
  await page.goto("/goals");
  await page.getByRole("link", { name: /高考数学/ }).click();
  await page.getByRole("button", { name: "开始摸底" }).click();
  await expect(page.getByText(/已完成 0 题/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "给点提示" })).toHaveCount(0);
  const skip = page.getByRole("button", { name: "不会，跳过" });
  const result = page.getByRole("button", { name: "查看结果" });
  for (let n = 1; n <= 25; n++) {
    await skip.click();
    await expect(page.getByText(new RegExp(`已完成 ${n} 题`))).toBeVisible();
    await expect(skip.or(result)).toBeVisible();
    if (await result.isVisible()) break;
  }
  await result.click();
  await expect(page.getByRole("heading", { name: "摸底结果" })).toBeVisible();
  await expect(page.getByText("没有测到")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "可以跳过 0 课" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /重点学 [1-9]\d* 课/ })).toBeVisible();
  await page.getByRole("link", { name: "返回目标" }).click();
  await expect(page.getByRole("button", { name: /摸底/ })).toHaveCount(0);
  await expect(page.getByText("重点学", { exact: true }).first()).toBeVisible();
});
