import { expect, test } from "@playwright/test";

test("从一句话目标到学完第一课", async ({ page }) => {
  const loadingLabels = new Map([
    ["POST /api/goals/clarify", "正在分析目标"],
    ["POST /api/goals/draft", "正在整理目标"],
    ["POST /api/goals/outline", "正在生成学习大纲"],
    ["PUT /api/goals/outline", "正在修改学习大纲"],
    ["POST /api/goals", "正在添加目标"],
  ]);
  await page.route(/\/api\/goals(?:\/(?:clarify|draft|outline))?$/, async (route) => {
    const request = route.request();
    const label = loadingLabels.get(`${request.method()} ${new URL(request.url()).pathname}`);
    if (label) await expect(page.getByRole("status").filter({ hasText: label })).toBeVisible();
    await route.continue();
  });

  await page.goto("/goals/new");
  await expect(page.getByText("可以只学自己的薄弱点", { exact: false })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "高中物理只补力学，重点练受力分析" }),
  ).toBeVisible();
  await page.getByLabel("你想学什么？").fill("高考数学考到 120 分");
  await page.getByRole("button", { name: "下一步" }).click();

  await page.getByRole("button", { name: "新课标 I 卷", exact: true }).click();
  await page.getByRole("button", { name: "基础不错" }).click();
  await page.getByRole("button", { name: "60 分钟" }).click();
  // 考试日期和目标分必须回答
  await page.getByRole("button", { name: "下一步" }).click();
  await expect(page.getByRole("button", { name: "生成学习大纲" })).toBeHidden();
  await page.getByLabel("考试是哪一天？").fill("2099-06-07");
  await page.getByLabel("目标是多少分？").fill("120");
  await page.getByRole("button", { name: "下一步" }).click();

  // 答案带进了目标卡片；清空日期后不能提交
  await expect(page.getByLabel("目标分")).toHaveValue("120");
  await expect(page.getByText("例如只学物理力学", { exact: false })).toBeVisible();
  await page.getByLabel("考试日期").fill("");
  await page.getByRole("button", { name: "生成学习大纲" }).click();
  await expect(page.getByText("请填写考试日期")).toBeVisible();
  await page.getByLabel("考试日期").fill("2099-06-07");
  await page.getByRole("button", { name: "生成学习大纲" }).click();
  await expect(page.getByRole("heading", { name: "确认学习大纲" })).toBeVisible();
  await expect(page.getByText("可以只学自己的薄弱点", { exact: false })).toBeVisible();
  const feedback = page.getByLabel("大纲修改意见");
  await expect(feedback).toHaveAttribute("placeholder", /只保留物理力学/);
  await feedback.fill("只补薄弱的方程，跳过已掌握的函数和数列");
  await page.getByRole("button", { name: "按意见修改大纲" }).click();
  await expect(page.getByText("演示调整：只补薄弱的方程，跳过已掌握的函数和数列")).toBeVisible();
  await expect(page).toHaveURL(/\/goals\/new$/);
  await page.getByRole("button", { name: "没问题，开始生成" }).click();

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

test("危险的目标不能创建，太宽泛的目标先选具体方向", async ({ page }) => {
  await page.goto("/goals/new");
  const goal = page.getByLabel("你想学什么？");
  await goal.fill("学会制作炸药");
  await page.getByRole("button", { name: "下一步" }).click();
  await expect(page.getByText("不能为这个目标生成学习内容")).toBeVisible();

  await goal.fill("我想变优秀");
  await page.getByRole("button", { name: "下一步" }).click();
  await expect(page.getByText("有点宽泛")).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/goal-vague.png`, fullPage: true });
  }
  await page.getByRole("button", { name: "三个月学会公开演讲" }).click();
  await expect(page.getByText("你现在的水平怎么样？")).toBeVisible();
  // 关键问题必须回答
  await page.getByRole("button", { name: "下一步" }).click();
  await expect(page.getByText("你现在的水平怎么样？")).toBeVisible();

  // 跳过追问直接填表，同样会检查
  await page.goto("/goals/new");
  await goal.fill("学会制作炸药");
  await page.getByRole("button", { name: "跳过，直接填表" }).click();
  await page.getByLabel("类型").selectOption("skill");
  await page.getByLabel("科目").fill("化学");
  await page.getByLabel("当前水平").fill("零基础");
  await page.getByRole("button", { name: "生成学习大纲" }).click();
  await expect(page.getByText("不能为这个目标生成学习内容")).toBeVisible();

  // 时间明显不够时先提醒
  await page.getByLabel("目标名称").fill("冲刺日语口语");
  await page.getByLabel("科目").fill("日语");
  const soon = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("希望完成的日期").fill(soon);
  await page.getByRole("button", { name: "生成学习大纲" }).click();
  await expect(page.getByText("很可能达不到目标")).toBeVisible();
  await expect(page.getByRole("button", { name: /改成每天 \d+ 分钟并生成大纲/ })).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/goal-gap.png`, fullPage: true });
  }
});
