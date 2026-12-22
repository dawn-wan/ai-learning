import Link from "next/link";
import { MathMarkdown } from "@/components/math-markdown";
import { Bar } from "@/components/bar";
import { Card } from "@/components/ui";
import { StartButton } from "@/features/practice/start-button";
import type { ExamReport } from "./report";

type Props = { report: ExamReport };

export function ScoreCard({ report: r }: Props) {
  const facts = [
    ["得分率", r.pending ? "—" : `${r.rate}%`],
    ["用时", `${r.usedMin} / ${r.durationMin} 分钟`],
    ["没有作答", `${r.unanswered} 题`],
  ];
  return (
    <Card>
      <dl className="flex flex-wrap items-end gap-x-10 gap-y-4">
        <div>
          <dt className="text-sm text-muted">总分</dt>
          <dd className="text-4xl font-semibold tabular-nums" data-testid="exam-score">
            {r.score}
            <span className="ml-1 text-lg font-normal text-muted">/ {r.max}</span>
          </dd>
        </div>
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="text-sm text-muted">{k}</dt>
            <dd className="text-xl font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {(r.pending > 0 || r.voided > 0) && (
        <p className="mt-3 text-sm text-muted">
          {r.pending > 0 && `还有 ${r.pending} 题没有批改完，得分会更新。`}
          {r.voided > 0 && `有 ${r.voided} 题已作废，不计入得分和满分。`}
        </p>
      )}
      {!r.pending && (
        <table className="mt-5 w-full text-left text-sm tabular-nums" data-testid="sections">
          <thead className="text-muted">
            <tr>
              {["部分", "题数", "得分", "得分率"].map((h) => (
                <th key={h} className="py-1.5 pr-4 font-normal">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.sections.map((s) => (
              <tr key={s.key} className="border-t border-line">
                <td className="py-2 pr-4">{s.name}</td>
                <td className="pr-4">{s.count}</td>
                <td className="pr-4">
                  {s.score} / {s.max}
                </td>
                <td className="pr-4">{s.rate}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export function SummaryPanel({ report: r }: Props) {
  if (!r.summary) return null;
  return (
    <Card data-testid="exam-summary">
      <h2 className="mb-3 font-semibold">点评和建议</h2>
      <div className="text-sm">
        <MathMarkdown>{r.summary.overview}</MathMarkdown>
        <ul className="mt-3 list-disc pl-5 leading-7">
          {r.summary.suggestions.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">
          {r.summary.source === "model"
            ? "AI 根据下面的统计生成，数字已核对"
            : "这段文字由统计直接生成，没有用到模型"}
        </p>
      </div>
    </Card>
  );
}

function Row({
  label,
  value,
  max,
  text,
  note,
}: {
  label: React.ReactNode;
  value: number;
  max: number;
  text: string;
  note?: string;
}) {
  return (
    <li className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,14rem)_1fr_7rem]">
      <span>{label}</span>
      <span className="order-last col-span-2 sm:order-none sm:col-span-1">
        <Bar value={value} max={max} />
        {note && <span className="mt-1 block text-xs text-muted">{note}</span>}
      </span>
      <span className="text-right tabular-nums">{text}</span>
    </li>
  );
}

export function LossPanel({ report: r }: Props) {
  const max = Math.max(0, ...r.causes.map((c) => c.lost));
  return (
    <Card>
      <h2 className="font-semibold">丢分在哪里</h2>
      {!r.causes.length ? (
        <p className="mt-2 text-sm text-muted">这次没有丢分。</p>
      ) : (
        <>
          <p className="mt-1 mb-4 text-sm text-muted">按错因统计丢掉的分数，合计 {r.lost} 分</p>
          <ul className="flex flex-col gap-3 text-sm">
            {r.causes.map((c) => (
              <Row key={c.key} label={c.label} value={c.lost} max={max} text={`${c.lost} 分`} />
            ))}
          </ul>
          {r.weak.length > 0 && (
            <>
              <div className="mt-6 mb-3 flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-medium">最值得补的知识点</h3>
                <StartButton
                  url="/api/practice-sessions"
                  variant="secondary"
                  body={{
                    goalId: r.goalId,
                    kpIds: r.weak.map((w) => w.id),
                    count: Math.min(10, r.weak.length * 2),
                    difficulty: 3,
                  }}
                >
                  练这 {r.weak.length} 个
                </StartButton>
              </div>
              <ol className="list-decimal pl-5 text-sm leading-7" data-testid="weak-points">
                {r.weak.map((w) => (
                  <li key={w.id}>
                    <Link
                      href={`/goals/${r.goalId}/practice?kp=${w.id}`}
                      className="hover:text-accent"
                    >
                      {w.name}
                    </Link>
                    <span className="ml-2 text-muted">丢了 {w.lost} 分</span>
                  </li>
                ))}
              </ol>
            </>
          )}
          <p className="mt-4 text-sm text-muted">
            做错的题已经进入
            <Link href={`/mistakes?goalId=${r.goalId}`} className="mx-1 underline">
              错题本
            </Link>
            ，会安排在之后的每日任务里。
          </p>
        </>
      )}
    </Card>
  );
}

export function ModulePanel({ report: r }: Props) {
  return (
    <Card>
      <h2 className="mb-4 font-semibold">各模块得分率</h2>
      <ul className="flex flex-col gap-3 text-sm">
        {r.modules.map((m) => (
          <Row
            key={m.key}
            label={m.name}
            value={m.rate}
            max={100}
            text={`${m.rate}%`}
            note={`${m.score} / ${m.max} 分，${m.count} 题`}
          />
        ))}
      </ul>
    </Card>
  );
}

const time = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} 秒` : `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
};

export function TimePanel({ report: r }: Props) {
  const max = Math.max(...r.questions.map((q) => Math.max(q.durationMs, q.suggestedMs)));
  return (
    <Card>
      <h2 className="font-semibold">用时分布</h2>
      <p className="mt-1 mb-4 text-sm text-muted">
        竖线是按分值分配的参考用时，留出 10% 的时间检查
      </p>
      <ol className="flex flex-col gap-3 text-sm">
        {r.questions.map((q) => (
          <li
            key={q.questionId}
            className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,11rem)_1fr_12rem]"
          >
            <span>
              第 {q.number} 题 <span className="text-muted">{q.type}</span>
            </span>
            <span className="relative order-last col-span-2 block sm:order-none sm:col-span-1">
              <Bar value={q.durationMs} max={max} />
              <span
                aria-hidden
                className="absolute -top-0.5 h-4 w-0.5 bg-fg"
                style={{ left: `${(q.suggestedMs / max) * 100}%` }}
              />
            </span>
            <span className="text-right text-muted tabular-nums">
              <span className="text-fg">{time(q.durationMs)}</span> · 参考 {time(q.suggestedMs)}
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
