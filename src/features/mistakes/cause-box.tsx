"use client";

import { useState } from "react";
import { JobProgress } from "@/components/job-progress";
import { MathMarkdown } from "@/components/math-markdown";
import { Badge, Button, Field, Notice, Select, Textarea } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { CAUSES, type Cause } from "@/core/causes";
import type { CauseSource } from "@/db/schema";
import { call } from "@/lib/client";

const SOURCE: Record<CauseSource, string> = {
  option: "根据你选的选项",
  rule: "",
  model: "AI 分析",
  user: "你修改过",
};

/** 错因：显示、等待分析、手动修改。 */
export function CauseBox({
  mistake: m,
  onChange,
}: {
  mistake: {
    id: string;
    cause: Cause | null;
    causeSource: CauseSource | null;
    analysis: string;
    manual: boolean;
    jobId: string | null;
  };
  onChange: () => void;
}) {
  const [jobId, setJobId] = useState(m.jobId);
  const [editing, setEditing] = useState(false);
  const [cause, setCause] = useState<Cause>(m.cause ?? "concept");
  const [analysis, setAnalysis] = useState(m.analysis);
  const { run, busy, error } = useAction();
  if (jobId) {
    return (
      <JobProgress
        jobId={jobId}
        label="分析错因"
        onDone={() => {
          setJobId(null);
          onChange();
        }}
      />
    );
  }
  return (
    <div className="rounded-lg bg-warn-soft p-4 text-sm" data-testid="cause">
      {editing ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await run(
              () => call(`/api/mistakes/${m.id}`, "PATCH", { cause, analysis }),
              {
                refresh: false,
              },
            );
            if (ok) {
              setEditing(false);
              onChange();
            }
          }}
        >
          <Field label="错因">
            <Select value={cause} onChange={(e) => setCause(e.target.value as Cause)}>
              {Object.entries(CAUSES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="具体错在哪里">
            <Textarea value={analysis} onChange={(e) => setAnalysis(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              保存
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              取消
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">错因</span>
            {m.cause ? (
              <Badge tone="warn">{CAUSES[m.cause]}</Badge>
            ) : (
              <span>{m.manual ? "你自己加入的题" : "还没有分析出来"}</span>
            )}
            {m.causeSource && <span className="text-muted">{SOURCE[m.causeSource]}</span>}
            <Button variant="ghost" className="ml-auto" onClick={() => setEditing(true)}>
              修改错因
            </Button>
            {!m.cause && !m.manual && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={async () => {
                  const r = await run(
                    () => call<{ jobId: string }>(`/api/mistakes/${m.id}/diagnose`, "POST"),
                    { refresh: false },
                  );
                  if (r) setJobId(r.jobId);
                }}
              >
                重新分析
              </Button>
            )}
          </div>
          {m.analysis && <MathMarkdown>{m.analysis}</MathMarkdown>}
        </>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  );
}
