"use client";

import { useRouter } from "next/navigation";
import { JobProgress } from "./job-progress";

/** 任务完成后刷新当前页面数据。 */
export function JobRefresh({ jobId, label }: { jobId: string; label: string }) {
  const router = useRouter();
  return <JobProgress jobId={jobId} label={label} onDone={() => router.refresh()} />;
}
