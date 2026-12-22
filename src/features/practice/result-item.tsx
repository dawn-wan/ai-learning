"use client";

import { useRouter } from "next/navigation";
import { QuestionResult } from "./question-result";
import type { PracticeQuestion } from "./service";

export function ResultItem({
  sessionId,
  question,
}: {
  sessionId: string;
  question: PracticeQuestion;
}) {
  const router = useRouter();
  return (
    <QuestionResult
      key={`${question.result!.status}-${question.result!.grading?.revisions}`}
      sessionId={sessionId}
      question={question}
      onChange={() => router.refresh()}
    />
  );
}
