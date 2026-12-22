"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { JobProgress } from "@/components/job-progress";
import { Button, Field, Select } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";

export function GoalPicker({
  goals,
  goalId,
}: {
  goals: { id: string; title: string }[];
  goalId: string;
}) {
  const router = useRouter();
  if (goals.length < 2) return null;
  return (
    <div className="mb-6 max-w-sm">
      <Field label="目标">
        <Select value={goalId} onChange={(e) => router.push(`/exams?goal=${e.target.value}`)}>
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

/** 准备新蓝图：AI 起草或自己填。 */
export function NewBlueprint({
  goalId,
  initialJobId,
  first,
}: {
  goalId: string;
  initialJobId: string | null;
  first: boolean;
}) {
  const router = useRouter();
  const [jobId, setJobId] = useState(initialJobId);
  const { run, busy, error } = useAction();
  const open = (id: string) => router.push(`/exams/blueprints/${id}`);
  const create = <T,>(ai: boolean) =>
    run(() => call<T>("/api/exams/blueprints", "POST", { goalId, ai }), { refresh: false });
  if (jobId) {
    return (
      <JobProgress
        jobId={jobId}
        label="起草考试蓝图"
        onDone={(job) => {
          setJobId(null);
          open((job.output as { blueprintId: string }).blueprintId);
        }}
      />
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant={first ? "primary" : "secondary"}
        disabled={busy}
        onClick={async () => {
          const r = await create<{ jobId: string }>(true);
          if (r) setJobId(r.jobId);
        }}
      >
        AI 起草蓝图
      </Button>
      <Button
        variant="ghost"
        disabled={busy}
        onClick={async () => {
          const r = await create<{ id: string }>(false);
          if (r) open(r.id);
        }}
      >
        自己填写
      </Button>
      {error && <span className="text-sm text-bad">{error}</span>}
    </div>
  );
}

export function StartExam({ blueprintId, missing }: { blueprintId: string; missing: number }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        disabled={busy}
        onClick={async () => {
          const r = await run(() => call<{ id: string }>("/api/exams", "POST", { blueprintId }), {
            refresh: false,
          });
          if (r) router.push(`/exams/${r.id}`);
        }}
      >
        {missing ? "组卷并出题" : "组一张卷子"}
      </Button>
      {error && <span className="text-sm text-bad">{error}</span>}
    </div>
  );
}

/** 批改进度，或者重新批改、重新写点评的按钮。 */
export function GradeProgress({
  examId,
  initialJobId,
  label,
}: {
  examId: string;
  initialJobId: string | null;
  /** 没有任务在跑时显示的按钮文字；为空表示不需要 */
  label: string | null;
}) {
  const router = useRouter();
  const [jobId, setJobId] = useState(initialJobId);
  const { run, busy, error } = useAction();
  if (jobId) {
    return (
      <JobProgress
        jobId={jobId}
        label="批改"
        onDone={() => {
          setJobId(null);
          router.refresh();
        }}
      />
    );
  }
  if (!label) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="secondary"
        disabled={busy}
        onClick={async () => {
          const r = await run(() => call<{ jobId: string }>(`/api/exams/${examId}/grade`, "POST"), {
            refresh: false,
          });
          if (r) setJobId(r.jobId);
        }}
      >
        {label}
      </Button>
      {error && <span className="text-sm text-bad">{error}</span>}
    </div>
  );
}
