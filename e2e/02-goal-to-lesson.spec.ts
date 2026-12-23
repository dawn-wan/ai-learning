import { expect, test } from "@playwright/test";

test("从一句话目标到学完第一课", async ({ page }) => {
  await page.goto("/goals/new");
  await page.getByLabel("你想学什么？").fill("高考数学考到 120 分");
  await page.getByRole("button", { name: "下一步" }).click();

  await page.getByRole("button", { name: "新课标 I 卷", exact: true }).click();
  await page.getByRole("button", { name: "基础不错" }).click();
  await page.getByRole("button", { name: "60 分钟" }).click();
  await page.getByRole("button", { name: "下一步" }).click();

  // 没填日期和目标分，不能提交
  await page.getByRole("button", { name: "确认并生成" }).click();
  await expect(page.getByText("请填写考试日期")).toBeVisible();
  await page.getByLabel("考试日期").fill("2099-06-07");
  await page.getByLabel("目标分").fill("120");
  await page.getByRole("button", { name: "确认并生成" }).click();

  await expect(page.getByText("还没有核对")).toBeVisible();
  await page.getByRole("link", { name: "知识点图谱" }).click();
  await expect(page.getByText("3 个模块，9 个知识点")).toBeVisible();

  // 导入大纲
  await page.getByRole("button", { name: "导入官方大纲" }).click();
  await page
    .getByLabel("大纲内容")
    .fill("# 函数\n二次函数\n指数函数与对数函数\n# 立体几何\n空间向量及其运算");
  await page.getByRole("button", { name: "开始导入" }).click();
  await expect(page.getByText("4 个模块，11 个知识点")).toBeVisible();
  await expect(page.getByText("大纲原文：「空间向量及其运算」")).toBeVisible();

  // 编辑和删除
  await page.getByRole("button", { name: "编辑 空间向量及其运算" }).click();
  await page.getByLabel("知识点名称").fill("空间向量");
  await page.getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("button", { name: "编辑 空间向量", exact: true })).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "删除 立体几何" }).click();
  await expect(page.getByText("3 个模块，10 个知识点")).toBeVisible();

  // 学习第一课
  await page.getByRole("link", { name: "返回目标" }).click();
  await expect(page.locator('li a[href^="/lessons/"]').first()).toBeVisible();
  await page.getByRole("link", { name: "开始学习" }).click();
  await expect(page.getByRole("heading", { name: "移项变号" })).toBeVisible();
  await expect(page.locator("[data-block=diagram] svg.mermaid")).toBeVisible();
  const example = page.locator("[data-block=example]").first();
  await expect(example.getByText("移项：")).toBeHidden();
  await example.getByRole("button", { name: "先自己想想" }).click();
  await expect(example.getByText("移项：")).toBeVisible();

  const block = page.locator("[data-block=key_point]");
  await block.getByRole("button", { name: "换个讲法" }).click();
  await expect(block.getByText("已按「another」重写")).toBeVisible();
  await block.getByRole("button", { name: "恢复上一版" }).click();
  await expect(block.getByText("已按「another」重写")).toBeHidden();

  await page.getByRole("button", { name: "标记学完" }).click();
  await expect(page.getByRole("button", { name: "已学完" })).toBeVisible();
  await page.getByRole("link", { name: "下一课" }).click();
  await expect(page.getByText("第 2 /")).toBeVisible();
  // 预生成过，不需要等待
  await expect(page.getByRole("heading", { name: "移项变号" })).toBeVisible();
});

test("不存在的目标显示 404", async ({ page }) => {
  await page.goto("/goals/not-a-uuid");
  await expect(page.getByText("没有找到这个页面")).toBeVisible();
});
