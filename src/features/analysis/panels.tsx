import Link from "next/link";
import { Bar } from "@/components/bar";
import { Badge, Card, cn } from "@/components/ui";
import { KP_STATUS } from "@/core/mastery";
import { StartButton } from "@/features/practice/start-button";
import type { Stats } from "./stats";
import { TimeChart } from "./time-chart";

export function StatTiles({ stats: s }: { stats: Stats }) {
  const { current: c, previous: p } = s;
  const mastered = s.status.find((x) => x.status === "mastered")!.count;
  const compare = (now: number | null, before: number | null, unit: string, better?: boolean) => {
    if (now === null || before === null || !p.answered) return null;
    const d = now - before;
    return {
      text: `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d)}${unit}，比之前 ${s.days} 天`,
      tone: !better || !d ? "text-muted" : d > 0 ? "text-good" : "text-bad",
    };
  };
  const tiles = [
    { label: "作答题数", value: c.answered, delta: compare(c.answered, p.answered, " 题") },
    {
      label: "得分率",
      value: c.rate === null ? "—" : `${c.rate}%`,
      delta: compare(c.rate, p.rate, " 个百分点", true),
    },
    {
      label: "答题用时",
      value: c.answered && !c.minutes ? "不到 1 分钟" : `${c.minutes} 分钟`,
      delta: compare(c.minutes, p.minutes, " 分钟"),
    },
    { label: "已掌握知识点", value: `${mastered} / ${s.points}`, delta: null },
  ];
  return (
    <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {tiles.map((t) => (
        <Card key={t.label}>
          <dt className="text-sm text-muted">{t.label}</dt>
          <dd className="mt-1 text-2xl font-semibold" data-testid={`stat-${t.label}`}>
            {t.value}
          </dd>
          {t.delta && <dd className={cn("mt-1 text-xs", t.delta.tone)}>{t.delta.text}</dd>}
        </Card>
      ))}
    </dl>
  );
}

export function TrendPanel({ stats: s }: { stats: Stats }) {
  return (
    <Card>
      <h2 className="mb-4 font-semibold">趋势</h2>
      <div className="grid gap-6 lg:grid-cols-2">
        <TimeChart
          title={s.days === 91 ? "每周作答题数" : "每天作答题数"}
          kind="bar"
          unit=" 题"
          points={s.trend.map((t) => ({
            label: t.label,
            value: t.answered,
            note: t.answered ? `错 ${t.wrong} 题` : undefined,
          }))}
        />
        <TimeChart
          title={s.days === 91 ? "每周得分率" : "每天得分率"}
          kind="line"
          unit="%"
          max={100}
          points={s.trend.map((t) => ({
            label: t.label,
            value: t.rate,
            note: t.answered ? `${t.answered} 题` : undefined,
          }))}
        />
      </div>
      <details className="mt-4 text-sm">
        <summary className="text-muted">查看数据表</summary>
        <div className="mt-3 max-h-80 overflow-auto">
          <table className="w-full text-left tabular-nums">
            <thead className="text-muted">
              <tr>
                {["日期", "作答", "做错", "得分率", "用时"].map((h) => (
                  <th key={h} className="py-1.5 pr-4 font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.trend.map((t) => (
                <tr key={t.label} className="border-t border-line">
                  <td className="py-1.5 pr-4">{t.label}</td>
                  <td className="pr-4">{t.answered}</td>
                  <td className="pr-4">{t.wrong}</td>
                  <td className="pr-4">{t.rate === null ? "—" : `${t.rate}%`}</td>
                  <td className="pr-4">{t.minutes} 分钟</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  );
}

/** readOnly：管理员看别人的数据，不能跳到对方的错题本或练习 */
export function CausePanel({ stats: s, readOnly }: { stats: Stats; readOnly?: boolean }) {
  const max = Math.max(0, ...s.causes.map((c) => c.count));
  return (
    <Card>
      <h2 className="font-semibold">错因分布</h2>
      <p className="mt-1 mb-4 text-sm text-muted">
        这段时间收进错题本的题，按错因统计（道）。摸底和强化练习里做错的不计入
      </p>
      {!s.causes.length ? (
        <p className="text-sm text-muted">这段时间没有错题。</p>
      ) : (
        <ul className="flex flex-col gap-3 text-sm">
          {s.causes.map((c) => (
            <li key={c.key} className="grid grid-cols-[8rem_1fr_2.5rem] items-center gap-3">
              <span>
                {c.key === "none" || readOnly ? (
                  c.label
                ) : (
                  <Link
                    href={`/mistakes?goalId=${s.goalId}&cause=${c.key}`}
                    className="hover:text-accent"
                  >
                    {c.label}
                  </Link>
                )}
              </span>
              <Bar value={c.count} max={max} />
              <span className="text-right tabular-nums">{c.count}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const SHOWN = 10;
const PRACTICE_POINTS = 5;

export function WeakPanel({ stats: s, readOnly }: { stats: Stats; readOnly?: boolean }) {
  const top = s.weak.slice(0, PRACTICE_POINTS);
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">薄弱点排行</h2>
          <p className="mt-1 text-sm text-muted">
            按提分空间排序：占比越大、掌握越差、影响后面内容越多，越靠前
          </p>
        </div>
        {top.length > 0 && !readOnly && (
          <StartButton
            url="/api/practice-sessions"
            body={{
              goalId: s.goalId,
              kpIds: top.map((w) => w.id),
              count: 10,
              difficulty: 3,
            }}
          >
            练习前 {top.length} 项（10 题）
          </StartButton>
        )}
      </div>
      {!s.weak.length ? (
        <p className="text-sm text-muted">
          做过的知识点都掌握得不错。没做过题的知识点不在这里，先从课程或摸底测试开始。
        </p>
      ) : (
        <ol className="flex flex-col gap-3 text-sm">
          {s.weak.slice(0, SHOWN).map((w) => (
            <li
              key={w.id}
              className="grid grid-cols-[1fr_3rem] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,14rem)_1fr_3rem]"
            >
              <span className="flex flex-wrap items-center gap-2">
                {readOnly ? (
                  w.name
                ) : (
                  <Link
                    href={`/goals/${s.goalId}/practice?kp=${w.id}`}
                    className="hover:text-accent"
                  >
                    {w.name}
                  </Link>
                )}
                <Badge tone={w.status === "weak" ? "bad" : "accent"}>{KP_STATUS[w.status]}</Badge>
              </span>
              <span className="order-last col-span-2 sm:order-none sm:col-span-1">
                <Bar value={w.mastery} max={100} />
                <span className="mt-1 block text-xs text-muted">
                  占全部内容 {w.weight}% · 作答 {w.attempts} 次
                </span>
              </span>
              <span className="text-right tabular-nums">{w.mastery}%</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
