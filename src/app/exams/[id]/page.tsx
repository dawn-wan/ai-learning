import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ExamView } from "@/features/exams/exam-view";
import { getExam } from "@/features/exams/service";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";
import { ocrReady } from "@/ocr/models";

export const metadata: Metadata = { title: "模拟考试" };

export default async function ExamPage({ params }: PageProps<"/exams/[id]">) {
  const { id } = await params;
  const exam = await orNotFound(getExam(await getCurrentUserId(), id));
  if (exam.status === "submitted") redirect(`/exams/${id}/report`);
  return <ExamView initial={exam} photo={ocrReady()} />;
}
