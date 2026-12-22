import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { GradeProgress } from "@/features/exams/exam-controls";
import { loadReport } from "@/features/exams/report";
import {
  LossPanel,
  ModulePanel,
  ScoreCard,
  SummaryPanel,
  TimePanel,
} from "@/features/exams/report-panels";
import { examJobKey, getExam } from "@/features/exams/service";
import { findActiveJob } from "@/features/jobs/service";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export const metadata: Metadata = { title: "考试报告" };

export default async function ReportPage({ params }: PageProps<"/exams/[id]/report">) {
  const { id } = await params;
  const userId = await getCurrentUserId();
  const exam = await orNotFound(getExam(userId, id));
  if (exam.status !== "submitted") redirect(`/exams/${id}`);
  const [report, jobId] = await Promise.all([
    loadReport(userId, id),
    findActiveJob(userId, examJobKey(id)),
  ]);
  const header = (
    <PageHeader
      title="考试报告"
      description={report.title}
      actions={
        <>
          <ButtonLink variant="secondary" href={`/exams?goal=${report.goalId}`}>
            返回模考
          </ButtonLink>
          <ButtonLink variant="secondary" href={`/print/exams/${id}`}>
            导出试卷
          </ButtonLink>
          {!report.abandoned && !report.pending && (
            <ButtonLink href={`/practice/${id}/result`}>逐题看解析</ButtonLink>
          )}
        </>
      }
    />
  );
  if (report.abandoned) {
    return (
      <>
        {header}
        <EmptyState title="这次没有作答">不计成绩，也不影响掌握度和错题本。</EmptyState>
      </>
    );
  }
  return (
    <>
      {header}
      <div className="flex flex-col gap-4">
        <GradeProgress
          key={jobId}
          examId={id}
          initialJobId={jobId}
          label={
            report.pending
              ? "继续批改"
              : !report.summary
                ? "写点评"
                : report.summary.outdated
                  ? "分数有改动，重新写点评"
                  : null
          }
        />
        <ScoreCard report={report} />
        {!report.pending && (
          <>
            <SummaryPanel report={report} />
            <LossPanel report={report} />
            <ModulePanel report={report} />
            <TimePanel report={report} />
          </>
        )}
      </div>
    </>
  );
}
