import { expect, test } from "@playwright/test";
import { login, pickDemo } from "./demo";

test("管理员开放注册后，新用户只看得到自己的数据", async ({ page, browser }) => {
  await page.goto("/goals");
  await page.getByRole("link", { name: /高考数学/ }).click();
  await page.waitForURL(/\/goals\/[\w-]+$/);
  const goalUrl = page.url();
  const user = { username: "小红", password: "xiaohong-pass" };

  const other = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const guest = await other.newPage();
  await guest.goto("/register");
  await expect(guest.getByText("没有开放注册")).toBeVisible();

  await page.goto("/settings/users");
  // 保存成功后才会变成选中，所以用 click
  await page.getByLabel("允许新用户自己注册").click();
  await expect(page.getByLabel("允许新用户自己注册")).toBeChecked();
  await page.reload();
  await expect(page.getByLabel("允许新用户自己注册")).toBeChecked();

  await guest.goto("/login");
  await guest.getByRole("link", { name: "注册" }).click();
  await guest.getByLabel("用户名").fill(user.username);
  await guest.getByLabel("密码", { exact: true }).fill(user.password);
  await guest.getByLabel("再输一次密码").fill(user.password);
  await guest.getByRole("button", { name: "注册" }).click();
  await expect(guest.getByRole("navigation", { name: "主导航" })).toBeVisible();
  await guest.goto("/goals");
  await expect(guest.getByText("高考数学")).toHaveCount(0);
  await guest.goto(goalUrl);
  await expect(guest.getByText("没有找到")).toBeVisible();
  await guest.goto("/mistakes");
  await expect(guest.getByText("解方程")).toHaveCount(0);
  await guest.goto("/settings/account");
  await expect(guest.getByText("全部用户")).toHaveCount(0);

  // 管理员重设密码后，对方要重新登录；登录后回到原来的页面
  await page.reload();
  const row = page.getByRole("listitem").filter({ hasText: "小红" });
  await row.getByRole("button", { name: "重设密码" }).click();
  await page.getByLabel("小红 的新密码").fill("changed-pass");
  await page.getByRole("button", { name: "保存" }).click();
  await expect(page.getByLabel("小红 的新密码")).toHaveCount(0);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/users.png` });
  await guest.getByLabel("当前密码").fill("x");
  await guest.getByLabel("新密码", { exact: true }).fill("12345678");
  await guest.getByLabel("再输一次新密码").fill("12345678");
  await guest.getByRole("button", { name: "修改密码" }).click();
  await expect(guest).toHaveURL(/\/login\?next=/);
  await login(guest, { ...user, password: "changed-pass" });
  await expect(guest).toHaveURL(/3100\/settings\/account$/);
  await other.close();
});

test("管理员添加用户；普通用户改不了配置，先摸底，会的课不再安排；管理员能看到学习情况", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const shot = async (p: typeof page, name: string) => {
    if (!process.env.SHOT_DIR) return;
    await p.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true });
  };
  const user = { username: "小明", password: "xiaoming-pass" };
  await page.goto("/settings/users");
  await page.getByLabel("用户名").fill(user.username);
  await page.getByLabel("初始密码").fill(user.password);
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await expect(page.getByText("已添加「小明」")).toBeVisible();
  const mingRow = page.getByRole("listitem").filter({ hasText: "小明" });
  await mingRow.getByRole("button", { name: "设置目标额度" }).click();
  await mingRow.getByLabel("目标数量上限").fill("1");
  await mingRow.getByLabel("每日操作上限").fill("3");
  await mingRow.getByRole("button", { name: "保存额度" }).click();
  await expect(mingRow).toContainText("最多保留 1 个目标 · 每天可操作 3 次");

  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const ming = await context.newPage();
  await ming.goto("/login");
  await login(ming, user);
  await ming.getByRole("link", { name: "设置" }).click();
  await expect(ming.getByText("管理员可以查看你的目标")).toBeVisible();
  await expect(ming.getByRole("link", { name: "模型" })).toHaveCount(0);
  for (const path of ["/settings/models", "/settings/usage", "/settings/users"]) {
    await ming.goto(path);
    await expect(ming.getByText("没有找到")).toBeVisible();
  }
  const denied = await ming.request.put("/api/llm/budget", {
    data: { day: 999, month: null },
    headers: { origin: "http://127.0.0.1:3100" },
  });
  expect(denied.status()).toBe(403);

  // 用管理员配置的模型建目标
  await ming.goto("/goals/new");
  await ming.getByLabel("你想学什么？").fill("高考数学考到 120 分");
  await ming.getByRole("button", { name: "下一步" }).click();
  await ming.getByRole("button", { name: "新课标 I 卷", exact: true }).click();
  await ming.getByRole("button", { name: "基础不错" }).click();
  await ming.getByRole("button", { name: "60 分钟" }).click();
  await ming.getByLabel("考试是哪一天？").fill("2099-06-07");
  await ming.getByLabel("目标是多少分？").fill("120");
  await ming.getByRole("button", { name: "下一步" }).click();
  await ming.getByRole("button", { name: "生成学习大纲" }).click();
  await ming.getByRole("button", { name: "没问题，开始生成" }).click();
  await expect(ming.getByText("先测一下，会的就不用从头学")).toBeVisible({ timeout: 30_000 });
  await shot(ming, "goal-new");
  await ming.goto("/goals/new");
  await expect(ming.getByText("最多可保留 1 个目标", { exact: false })).toBeVisible();
  await ming.goto("/");
  await expect(ming.getByText("先测一下，会的就不用从头学")).toBeVisible();
  await shot(ming, "home-new");
  await ming.getByRole("button", { name: "开始摸底" }).click();
  const skip = ming.getByRole("button", { name: "不会，跳过" });
  const result = ming.getByRole("button", { name: "查看结果" });
  await expect(ming.getByText(/已完成 0 题/)).toBeVisible({ timeout: 30_000 });
  for (let n = 1; n <= 25; n++) {
    // 单选题都做对，填空题都跳过
    if (await ming.locator("fieldset label").count()) {
      await pickDemo(ming, true);
      await ming.getByRole("button", { name: "提交", exact: true }).click();
    } else {
      await skip.click();
    }
    await expect(ming.getByText(new RegExp(`已完成 ${n} 题`))).toBeVisible();
    await expect(skip.or(result)).toBeVisible();
    if (await result.isVisible()) break;
  }
  await result.click();
  await expect(ming.getByRole("heading", { name: "接下来怎么学" })).toBeVisible();
  await shot(ming, "placement-result");
  await ming.getByRole("link", { name: "查看今日任务" }).click();
  await expect(ming.getByText("摸底时没做对，优先学").first()).toBeVisible();
  await expect(ming.getByText("先测一下")).toHaveCount(0);
  await context.close();

  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: "小明" })).toContainText("1 个目标");
  await page.getByRole("link", { name: "查看小明的学习情况" }).click();
  await expect(page.getByRole("heading", { name: "小明的学习情况" })).toBeVisible();
  await expect(page.getByText("查看作答和答案").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /练习/ })).toHaveCount(0);
  await shot(page, "user-detail");
});
