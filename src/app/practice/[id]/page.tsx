import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PracticeView } from "@/features/practice/practice-view";
import { getSession, openExamId } from "@/features/practice/service";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";
import { ocrReady } from "@/ocr/models";

export const metadata: Metadata = { title: "练习" };

export default async function PracticePage({ params }: PageProps<"/practice/[id]">) {
  const { id } = await params;
  const userId = await getCurrentUserId();
  const examId = await orNotFound(openExamId(userId, id));
  if (examId) redirect(`/exams/${examId}`);
  const session = await orNotFound(getSession(userId, id));
  if (session.status === "submitted") redirect(`/practice/${id}/result`);
  return <PracticeView initial={session} photo={ocrReady()} />;
}
