import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { pickDemo } from "./demo";

async function sql(text: string) {
  const pool = new Pool({ connectionString: process.env.E2E_DATABASE_URL, max: 1 });
  try {
    return await pool.query(text);
  } finally {
    await pool.end();
  }
}

const shot = async (page: Page, name: string) => {
  if (!process.env.SHOT_DIR) return;
  const path = (s: string) => `${process.env.SHOT_DIR}/${name}${s}.png`;
  await page.screenshot({ path: path(""), fullPage: true });
  const size = page.viewportSize()!;
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path("-m"), fullPage: true });
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize(size);
};

const card = (page: Page, n: number) =>
  page.getByRole("button", { name: new RegExp(`^第 ${n} 题`) });
const seconds = async (page: Page) => {
  const [h, m, s] = (await page.getByRole("timer").innerText()).split(":").map(Number);
  return h * 3600 + m * 60 + s;
};

/** 组一张卷子并开始。 */
async function begin(page: Page) {
  await page.goto("/exams");
  await page.getByRole("button", { name: /^组/ }).click();
  await page.waitForURL(/\/exams\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "开始考试" }).click({ timeout: 40_000 });
  await expect(page.getByRole("timer")).toBeVisible();
}

test("AI 起草蓝图，核对修改后才能组卷", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "模考" }).click();
  await page.getByRole("button", { name: "AI 起草蓝图" }).click();
  await page.waitForURL(/\/exams\/blueprints\//);
  await expect(page.getByText("请对照考试的官方说明")).toBeVisible();
  await expect(page.getByTestId("total-score")).toHaveText("37");
  await shot(page, "blueprint");
  const part = page.getByRole("group", { name: "第 1 部分" });
  await part.getByLabel("每题分值").fill("5,6");
  await expect(part.getByText("和题数 3 不一致")).toBeVisible();
  await expect(page.getByRole("button", { name: "已核对，可以使用" })).toBeDisabled();
  await part.getByLabel("每题分值").fill("5,6,7");
  await expect(page.getByTestId("total-score")).toHaveText("40");
  await page.getByRole("button", { name: "先保存，以后再核对" }).click();
  await expect(page.getByText("还没有核对")).toBeVisible();
  await expect(page.getByRole("button", { name: /^组/ })).toHaveCount(0);
  await page.getByRole("link", { name: "去核对" }).click();
  await page.getByRole("button", { name: "已核对，可以使用" }).click();
  await expect(page.getByText(/5 题 · 40 分 · 30 分钟/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^组/ })).toBeVisible();
});

test("考试中刷新和断网都不丢答案，改本机时间不影响计时，交卷后看到报告", async ({
  page,
  context,
}) => {
  await begin(page);
  await expect(page.getByRole("button", { name: "给点提示" })).toHaveCount(0);
  const first = await seconds(page);
  expect(first).toBeGreaterThan(1790);
  expect(first).toBeLessThanOrEqual(1800);

  await pickDemo(page, true);
  await page.getByRole("button", { name: "标记，回头再看" }).click();
  await expect(card(page, 1)).toHaveAccessibleName("第 1 题，已作答，已标记");
  await expect(page.getByTestId("save-state")).toHaveText("已保存");
  await page.reload();
  await expect(card(page, 1)).toHaveAccessibleName("第 1 题，已作答，已标记");
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(1);

  // 断网时继续作答：先存在本机，网络恢复后自动补发
  await context.setOffline(true);
  await card(page, 4).click();
  await page.getByLabel("答案").fill("12345");
  await expect(page.getByTestId("save-state")).toContainText("连不上服务器");
  await context.setOffline(false);
  await expect(page.getByTestId("save-state")).toHaveText("已保存");
  const { rows } = await sql(`select drafts::text d from practice_sessions
    where mode = 'exam' and status = 'active'`);
  expect(rows[0].d).toContain("12345");

  // 本机时间拨快 3 小时，剩余时间不变
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 3 * 3600_000;
  });
  await card(page, 5).click();
  await page.waitForTimeout(600);
  expect(await seconds(page)).toBeGreaterThan(1700);
  await page.getByLabel("你的解答").fill("移项，两边同除以系数，得到结果。");
  await shot(page, "exam");

  page.on("dialog", (d) => {
    expect(d.message()).toContain("还有 2 题没有作答，标记了 1 题");
    void d.accept();
  });
  await page.getByRole("button", { name: "交卷", exact: true }).click();
  await page.waitForURL(/\/report$/);
  await expect(page.getByTestId("exam-summary")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("exam-score")).toContainText("/ 40");

  // 各部分得分之和等于总分
  const total = Number((await page.getByTestId("exam-score").innerText()).split("/")[0]);
  expect(total).toBeGreaterThanOrEqual(5);
  const cells = await page
    .getByTestId("sections")
    .locator("tbody tr td:nth-child(3)")
    .allInnerTexts();
  expect(cells.reduce((s, c) => s + Number(c.split("/")[0]), 0)).toBeCloseTo(total, 5);
  await expect(page.getByTestId("weak-points").getByRole("listitem").first()).toContainText("丢了");
  await shot(page, "report");

  await page.getByRole("link", { name: "逐题看解析" }).click();
  await expect(page.getByRole("heading", { name: "逐题解析" })).toBeVisible();
  await expect(page.getByTestId("question-result").first()).toBeVisible();
  await page.goto("/exams");
  await expect(page.getByTestId("prediction")).toContainText("再完成 2 次模考后显示");
});

test("到时间自动交卷；两次完整模考后显示预测分", async ({ page }) => {
  await begin(page);
  await page.getByRole("radio").first().check();
  await expect(page.getByTestId("save-state")).toHaveText("已保存");
  await sql(`update practice_sessions set deadline_at = now() + interval '4 seconds'
    where mode = 'exam' and status = 'active'`);
  await page.reload();
  await expect(page.getByRole("timer")).toBeVisible();
  // 不做任何操作，等它自己交卷
  await page.waitForURL(/\/report$/, { timeout: 20_000 });
  await expect(page.getByTestId("exam-summary")).toBeVisible({ timeout: 30_000 });

  // 演示卷满分只有 40，把目标满分改小，让它算作完整的卷子
  await sql(`update goals set spec = jsonb_set(jsonb_set(spec, '{totalScore}', '40'), '{targetScore}', '35')
    where type = 'exam' and status = 'active'`);
  await page.goto("/exams");
  await expect(page.getByTestId("prediction")).toContainText("估算，仅供参考");
  await expect(page.getByTestId("prediction")).toContainText(/\d+～\d+/);
  await expect(page.getByRole("img", { name: /历次模考得分率/ })).toBeVisible();
  await shot(page, "exams");
});
