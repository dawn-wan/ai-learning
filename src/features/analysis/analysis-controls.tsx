"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { JobProgress } from "@/components/job-progress";
import { MathMarkdown } from "@/components/math-markdown";
import { Button, Card, Field, Select } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";
import type { Summary } from "./summary";

/** 目标和时间范围，作用于下面所有内容。 */
export function AnalysisFilters({
  path = "/analysis",
  goals,
  goalId,
  days,
  ranges,
}: {
  path?: string;
  goals: { id: string; title: string }[];
  goalId: string;
  days: number;
  ranges: [string, string][];
}) {
  const router = useRouter();
  const go = (goal: string, d: string) => router.push(`${path}?goal=${goal}&days=${d}`);
  return (
    <div className="mb-6 flex flex-wrap gap-3">
      <Field label="时间范围">
        <Select value={days} onChange={(e) => go(goalId, e.target.value)}>
          {ranges.map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="目标">
        <Select value={goalId} onChange={(e) => go(e.target.value, String(days))}>
          {goals.map((g) => (
            <option key={g.id} value={g.id}>
              {g.title}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}

export function SummaryCard({
  goalId,
  days,
  summary: s,
  initialJobId,
  enabled,
}: {
  goalId: string;
  days: number;
  summary: Summary | null;
  initialJobId: string | null;
  enabled: boolean;
}) {
  const router = useRouter();
  const [jobId, setJobId] = useState(initialJobId);
  const { run, busy, error } = useAction();
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">AI 总结</h2>
        {!jobId && enabled && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={async () => {
              const r = await run(
                () => call<{ jobId: string }>(`/api/goals/${goalId}/summary`, "POST", { days }),
                { refresh: false },
              );
              if (r) setJobId(r.jobId);
            }}
          >
            {s ? "重新生成" : "生成总结"}
          </Button>
        )}
      </div>
      {jobId ? (
        <div className="mt-3">
          <JobProgress
            jobId={jobId}
            label="写总结"
            onDone={() => {
              setJobId(null);
              router.refresh();
            }}
          />
        </div>
      ) : s ? (
        <div className="mt-3 text-sm" data-testid="summary">
          <MathMarkdown>{s.overview}</MathMarkdown>
          <ul className="mt-3 list-disc pl-5 leading-7">
            {s.suggestions.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">
            {s.source === "model"
              ? `AI 根据 ${s.date} 的统计生成，数字已核对`
              : `AI 写的数字和统计对不上，这里改用 ${s.date} 的统计直接生成`}
          </p>
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted">
          {enabled ? "把下面的统计写成一段话，并给出建议。" : "这段时间还没有作答，先做几道题。"}
        </p>
      )}
      {error && <p className="mt-2 text-sm text-bad">{error}</p>}
    </Card>
  );
}
