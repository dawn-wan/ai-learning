"use client";

import { useEffect, useRef, useState } from "react";
import { call, errorText } from "@/lib/client";
import type { getJob } from "@/features/jobs/service";
import { Button, Notice, Progress } from "./ui";

type Job = Awaited<ReturnType<typeof getJob>>;

/** 显示后台任务进度，完成后回调。失败时可以重试。 */
export function JobProgress({
  jobId,
  label,
  note = "可以离开这个页面，任务会在后台继续。",
  onDone,
}: {
  jobId: string;
  label: string;
  note?: string;
  onDone: (job: Job) => void;
}) {
  const [job, setJob] = useState<Job>();
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    async function poll() {
      try {
        const next = await call<Job>(`/api/jobs/${jobId}`);
        if (!alive) return;
        setJob(next);
        setError("");
        if (next.status === "succeeded") return done.current(next);
        if (next.status === "failed") return;
      } catch (e) {
        if (!alive) return;
        setError(errorText(e));
      }
      timer = setTimeout(poll, 1200);
    }
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [jobId, round]);

  if (job?.status === "failed") {
    return (
      <Notice tone="bad">
        <p>
          {label}失败：{job.error}
        </p>
        <Button
          variant="secondary"
          className="mt-3 text-fg"
          onClick={async () => {
            try {
              await call(`/api/jobs/${jobId}/retry`, "POST");
              setRound((r) => r + 1);
            } catch (e) {
              setError(errorText(e));
            }
          }}
        >
          重试
        </Button>
      </Notice>
    );
  }
  return (
    <div className="rounded-lg border border-line bg-surface p-4" aria-live="polite">
      <div className="mb-2 flex justify-between gap-4 text-sm">
        <span>{label}</span>
        <span className="text-muted">{job?.stage || "排队中"}</span>
      </div>
      <Progress value={job?.progress ?? 0} label={label} />
      <p className="mt-2 text-xs text-muted">
        {error ||
          (job?.stalled
            ? "等待时间偏长，请确认后台任务进程正在运行（npm run dev 会一起启动）。"
            : note)}
      </p>
    </div>
  );
}
