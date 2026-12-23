import { expect, test } from "@playwright/test";
import { login } from "./demo";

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

  await page.goto("/settings/account");
  // 保存成功后才会变成选中，所以用 click
  await page.getByLabel("允许新用户注册").click();
  await expect(page.getByLabel("允许新用户注册")).toBeChecked();
  await page.reload();
  await expect(page.getByLabel("允许新用户注册")).toBeChecked();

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
  await expect(guest.getByText("用户管理")).toHaveCount(0);

  // 管理员重设密码后，对方要重新登录；登录后回到原来的页面
  await page.reload();
  await page.getByRole("button", { name: "重设密码" }).click();
  await page.getByLabel("小红 的新密码").fill("changed-pass");
  await page.getByRole("button", { name: "保存" }).click();
  await expect(page.getByLabel("小红 的新密码")).toHaveCount(0);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/account.png` });
  await guest.getByLabel("当前密码").fill("x");
  await guest.getByLabel("新密码", { exact: true }).fill("12345678");
  await guest.getByLabel("再输一次新密码").fill("12345678");
  await guest.getByRole("button", { name: "修改密码" }).click();
  await expect(guest).toHaveURL(/\/login\?next=/);
  await login(guest, { ...user, password: "changed-pass" });
  await expect(guest).toHaveURL(/3100\/settings\/account$/);
  await other.close();
});
