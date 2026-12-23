import { mkdirSync, writeFileSync } from "node:fs";
import { and, eq, gte, sql } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { llmCalls } from "@/db/schema";
import { getLlmState } from "@/features/llm-settings/service";
import { DEFAULT_USER_ID } from "@/db/default-user";
import { mapLimit } from "@/lib/map-limit";
import { CASES } from "./cases";

/**
 * 用设置页里配置的模型跑评测集，比较改提示词或换模型前后的合格率。
 * 用法：npm run eval                全部
 *       npm run eval -- 任务名 ...  只跑指定任务
 * 会产生真实费用，受预算限制。
 */
const args = process.argv.slice(2);
const demo = args.includes("--demo");
const tasks = args.filter((a) => !a.startsWith("--"));
const cases = CASES.filter((c) => !tasks.length || tasks.includes(c.task));
const names = [...new Set(CASES.map((c) => c.task))];

// 用管理员的模型配置和预算
const userId = DEFAULT_USER_ID;
const state = await getLlmState(userId);
if (!cases.length) {
  console.error(`没有这个任务。可选：${names.join("、")}`);
  process.exitCode = 1;
} else if (state !== "ready" && !demo) {
  console.error("评测要用真实模型：请先在「设置 → 模型」里配置。只检查脚本能否运行可以加 --demo。");
  process.exitCode = 1;
} else {
  const started = new Date();
  console.log(`共 ${cases.length} 个样例，约 ${cases.reduce((s, c) => s + c.calls, 0)} 次调用\n`);
  const results = await mapLimit(cases, 3, async (c) => {
    let problem: string | null;
    try {
      problem = await c.run(userId);
    } catch (e) {
      problem = `出错：${e instanceof Error ? e.message : e}`;
    }
    console.log(
      `${problem === null ? "✓" : "✗"} ${c.task} · ${c.name}${problem ? `\n    ${problem}` : ""}`,
    );
    return { task: c.task, name: c.name, problem };
  });
  const summary = names.flatMap((task) => {
    const list = results.filter((r) => r.task === task);
    const passed = list.filter((r) => r.problem === null).length;
    return list.length ? [{ task, passed, total: list.length }] : [];
  });
  const usage = await getDb()
    .select({
      model: llmCalls.modelName,
      calls: sql<number>`count(*)::int`,
      cost: sql<number>`coalesce(sum(${llmCalls.cost}), 0)::float`,
    })
    .from(llmCalls)
    .where(and(eq(llmCalls.userId, userId), gte(llmCalls.createdAt, started)))
    .groupBy(llmCalls.modelName);
  console.log("");
  console.table(summary);
  console.table(usage);
  mkdirSync("evals/results", { recursive: true });
  const file = `evals/results/${started.toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(file, JSON.stringify({ started, summary, usage, results }, null, 2));
  console.log(`结果已保存到 ${file}`);
}
await closeDb();
