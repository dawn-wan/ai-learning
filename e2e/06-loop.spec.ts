import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { answerDemo } from "./demo";

/** 直接改时间，模拟过了几天。 */
async function sql(text: string) {
  const pool = new Pool({ connectionString: process.env.E2E_DATABASE_URL, max: 1 });
  try {
    return await pool.query(text);
  } finally {
    await pool.end();
  }
}

/** 接着 04：那道错题已经攻克，几天后到期复习，做对后间隔变长。 */
test("攻克的错题到期后出现在今日任务里，复习后安排到更晚", async ({ page }) => {
  await sql(`update review_cards set due_at = now() - interval '1 hour',
    last_review_at = now() - interval '4 days',
    log = jsonb_set(log, '{0,at}', to_jsonb(to_char((now() - interval '4 days') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')))
    where target_type = 'mistake'`);
  await page.goto("/");
  await page.getByRole("button", { name: "重新安排" }).click();
  const task = page.getByRole("listitem").filter({ hasText: "到了复习日期" });
  await expect(task).toContainText("错题 · 等比数列");
  await task.getByRole("button", { name: "开始" }).click();
  await page.waitForURL(/\/practice\//);
  await expect(page.getByRole("heading", { name: /到期复习/ })).toBeVisible();
  await expect(page.getByText("单选题")).toBeVisible({ timeout: 30_000 });
  await answerDemo(page, true);
  await page.getByRole("button", { name: "结束并查看结果" }).click();
  await expect(page.getByRole("heading", { name: "练习结果" })).toBeVisible();
  await page.goto("/");
  await expect(task.getByText("已完成")).toBeVisible();
  const { rows } = await sql(`select jsonb_array_length(log) n,
    extract(day from due_at - now())::int days from review_cards where target_type = 'mistake'`);
  expect(rows[0].n).toBe(2);
  expect(rows[0].days).toBeGreaterThan(4);
});

test("学习分析：数字与作答一致，能生成总结和专项练习", async ({ page }) => {
  // 把作答分散到几天里，看趋势图
  await sql(
    `update attempts set submitted_at = submitted_at - make_interval(days => (abs(hashtext(id::text)) % 6))`,
  );
  const { rows } =
    await sql(`select count(*)::int n, round(sum(score) * 100 / sum(max_score))::int rate
    from attempts where not voided and status = 'graded'`);
  await page.goto("/");
  await page.getByRole("link", { name: "分析" }).click();
  await expect(page.getByTestId("stat-作答题数")).toHaveText(String(rows[0].n));
  await expect(page.getByTestId("stat-得分率")).toHaveText(`${rows[0].rate}%`);
  await page.getByRole("button", { name: "生成总结" }).click();
  await expect(page.getByTestId("summary")).toContainText("数字已核对");
  await expect(page.getByTestId("summary")).toContainText(`作答 ${rows[0].n} 题`);

  // 图表可以用键盘查看
  const chart = page.getByRole("img", { name: /每天作答题数/ });
  await chart.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("figure").first()).toContainText(/\d 题/);
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/analysis.png`, fullPage: true });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.SHOT_DIR}/analysis-m.png`, fullPage: true });
    await page.goto("/");
    await expect(page.getByText(/距离考试/)).toBeVisible();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/home-m.png`, fullPage: true });
    await page.goto("/analysis");
  }
  await page.getByLabel("时间范围").selectOption({ label: "近 13 周" });
  await expect(page.getByRole("img", { name: /每周作答题数/ })).toBeVisible();
  await page.getByRole("button", { name: /^练习前 \d 项/ }).click();
  await page.waitForURL(/\/practice\//);
  await expect(page.getByRole("button", { name: "第 1 题" })).toBeVisible({ timeout: 30_000 });
});
