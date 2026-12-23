import type { Metadata } from "next";
import { Card, EmptyState, Notice, PageHeader, Progress } from "@/components/ui";
import { BudgetForm } from "@/features/llm-settings/budget-form";
import { getUsage } from "@/features/llm-settings/service";
import { requireAdmin } from "@/lib/current-user";
import { getBudgetStatus } from "@/llm/budget";
import { TASKS } from "@/llm/task";

export const metadata: Metadata = { title: "用量和预算" };

const money = (n: number) => `${n.toFixed(n > 0 && n < 0.01 ? 4 : 2)} 元`;
const taskLabel = (key: string) =>
  key === "probe" ? "测试连接" : (TASKS[key as keyof typeof TASKS]?.label ?? key);

type Row = {
  key: string;
  calls: number;
  failed: number;
  tokensIn: number;
  tokensOut: number;
  cost: number;
};

function UsageTable({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <Card>
      <h2 className="mb-3 font-semibold">{title}</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1 pr-4 font-normal">名称</th>
              {["调用", "未成功", "输入 token", "输出 token", "费用"].map((h) => (
                <th key={h} className="px-2 py-1 text-right font-normal whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-line">
                <td className="py-2 pr-4">{r.key}</td>
                <td className="px-2 text-right">{r.calls}</td>
                <td className="px-2 text-right">{r.failed}</td>
                <td className="px-2 text-right">{r.tokensIn.toLocaleString("zh-CN")}</td>
                <td className="px-2 text-right">{r.tokensOut.toLocaleString("zh-CN")}</td>
                <td className="px-2 text-right whitespace-nowrap">{money(r.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default async function UsagePage() {
  const { id: userId } = await requireAdmin();
  const [status, usage] = await Promise.all([getBudgetStatus(userId), getUsage(userId)]);
  const [day, month] = status;
  return (
    <>
      <PageHeader
        title="用量和预算"
        description="全站所有用户共用。费用按你填写的模型单价估算，以厂商账单为准。达到预算上限后停止生成新内容，做题和复习不受影响。"
      />
      <div className="flex flex-col gap-4">
        {status.map(
          (s) =>
            s.level !== "ok" && (
              <Notice key={s.period} tone={s.level === "warn" ? "warn" : "bad"}>
                {s.period === "day" ? "今日" : "本月"}已用 {money(s.spent)}，
                {s.level === "warn" ? "接近" : "已达到"}上限 {s.limit} 元。
              </Notice>
            ),
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {status.map((s) => (
            <Card key={s.period}>
              <p className="text-sm text-muted">{s.period === "day" ? "今日费用" : "本月费用"}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{money(s.spent)}</p>
              {s.limit !== null && (
                <div className="mt-3">
                  <Progress value={s.spent / s.limit} label="预算使用" />
                </div>
              )}
            </Card>
          ))}
        </div>
        <BudgetForm day={day.limit} month={month.limit} />
        {usage.byTask.length ? (
          <>
            <UsageTable
              title="最近 30 天，按任务"
              rows={usage.byTask.map((r) => ({ ...r, key: taskLabel(r.key) }))}
            />
            <UsageTable title="按模型" rows={usage.byModel} />
            {usage.byUser.length > 1 && <UsageTable title="按用户" rows={usage.byUser} />}
            <UsageTable title="按日期" rows={usage.byDay} />
          </>
        ) : (
          <EmptyState title="还没有调用记录" />
        )}
      </div>
    </>
  );
}
