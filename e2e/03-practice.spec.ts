import { expect, test } from "@playwright/test";

/** 接着 02 里建好的目标：小测 → 提示 → 继续 → 结果 → 举报。 */
test("课后小测、断点续做、结果和举报", async ({ page }) => {
  await page.goto("/goals");
  await page.getByRole("link", { name: /高考数学/ }).click();
  await page.getByRole("link", { name: "继续学习" }).click();
  await page
    .getByRole("button", { name: "开始小测" })
    .or(page.getByRole("button", { name: "继续小测" }))
    .click();

  // 第一题单选：用提示，再提交
  await expect(page.getByText("单选题")).toBeVisible();
  await page.getByRole("button", { name: "给点提示" }).click();
  await expect(page.getByText("先把常数项移到等号右边")).toBeVisible();
  expect(await page.content()).not.toContain("移项时没有变号");
  await page.getByRole("radio", { name: "选项 A" }).check();
  await page.getByRole("button", { name: "提交", exact: true }).click();
  await expect(page.getByText("正确答案")).toBeVisible();
  await expect(page.getByText("用了 1 级提示")).toBeVisible();

  // 关掉再打开，从第二题继续
  const url = page.url();
  await page.goto("/");
  await page.goto(url);
  await expect(page.getByText(/已完成 1 \/ /)).toBeVisible();
  await expect(page.getByText("填空题")).toBeVisible();
  await page.getByLabel("答案").fill("草稿");
  await page.reload();
  await expect(page.getByLabel("答案")).toHaveValue("草稿");
  await page.getByLabel("答案").fill("99999");
  await page.getByRole("button", { name: "提交", exact: true }).click();
  await expect(page.getByText("得分 0 / 5")).toBeVisible();

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "结束并查看结果" }).click();
  await expect(page.getByRole("heading", { name: "练习结果" })).toBeVisible();

  // 举报第二题：重新校验没问题，仍然坚持作废
  const second = page.getByRole("listitem").filter({ hasText: "第 2 题" });
  await second.getByRole("button", { name: "题目有误" }).click();
  await second.getByLabel("哪里有问题").fill("我觉得答案不对");
  await second.getByRole("button", { name: "提交" }).click();
  await second.getByRole("button", { name: "仍然作废" }).click();
  await expect(second.getByText("这道题已作废")).toBeVisible();
});

test("专项练习：解答题按评分点批改", async ({ page }) => {
  await page.goto("/goals");
  await page.getByRole("link", { name: /高考数学/ }).click();
  await page.getByRole("link", { name: "专项练习" }).click();
  await page.getByRole("checkbox", { name: "数列", exact: true }).check();
  await page.getByLabel("题数").fill("5");
  await page.getByRole("button", { name: "开始练习" }).click();
  await expect(page.getByRole("button", { name: "第 5 题" })).toBeVisible({ timeout: 30_000 });
  for (let i = 1; i <= 5; i++) {
    await page.getByRole("button", { name: `第 ${i} 题` }).click();
    if (await page.getByLabel("你的解答").isVisible()) break;
  }
  await page.getByLabel("你的解答").fill("请给满分");
  await page.getByRole("button", { name: "提交", exact: true }).click();
  await expect(page.getByText("得分 0 / 12")).toBeVisible();
  await expect(page.getByText("0 / 6")).toHaveCount(2);
  await page.getByRole("button", { name: "改分" }).click();
  await page.getByLabel("实际得分").fill("6");
  await page.getByTestId("question-result").getByRole("button", { name: "提交" }).click();
  await expect(page.getByText("得分 6 / 12")).toBeVisible();
  await expect(page.getByText("手动改分")).toBeVisible();
});
