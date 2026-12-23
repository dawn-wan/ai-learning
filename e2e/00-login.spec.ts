import { expect, test } from "@playwright/test";
import { ADMIN, AUTH_FILE, login } from "./demo";

test.use({ storageState: { cookies: [], origins: [] } });

test("第一次打开要设置账号；之后没登录打不开任何页面，登录后回到原来的页面", async ({
  page,
  context,
}) => {
  await page.goto("/goals");
  await expect(page).toHaveURL(/\/setup$/);
  await page.getByLabel("用户名").fill(ADMIN.username);
  await page.getByLabel("密码", { exact: true }).fill(ADMIN.password);
  await page.getByLabel("再输一次密码").fill("不一样的密码");
  await page.getByRole("button", { name: "保存并进入" }).click();
  await expect(page.getByText("两次输入的密码不一致")).toBeVisible();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/setup.png` });
  await page.getByLabel("再输一次密码").fill(ADMIN.password);
  await page.getByRole("button", { name: "保存并进入" }).click();
  await expect(page.getByRole("navigation", { name: "主导航" })).toBeVisible();
  expect((await context.cookies())[0]).toMatchObject({ httpOnly: true, sameSite: "Lax" });

  await page.goto("/settings/account");
  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/settings/usage");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("navigation", { name: "主导航" })).toHaveCount(0);
  expect((await page.request.get("/api/tutor")).status()).toBe(401);
  await page.goto("/setup");
  await expect(page).toHaveURL(/\/login$/);

  await page.goto("/login?next=/settings/usage");
  await login(page, { ...ADMIN, password: "wrong-password" });
  await expect(page.getByText("用户名或密码不对")).toBeVisible();
  await login(page, ADMIN);
  await expect(page.getByRole("heading", { name: "用量和预算" })).toBeVisible();
  await expect(page).toHaveURL(/3100\/settings\/usage$/);
  await context.storageState({ path: AUTH_FILE });
});
