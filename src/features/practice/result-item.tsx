"use client";

import { useRouter } from "next/navigation";
import { QuestionResult } from "./question-result";
import type { PracticeQuestion } from "./service";

export function ResultItem({ question }: { question: PracticeQuestion }) {
  const router = useRouter();
  return (
    <QuestionResult
      key={`${question.result!.status}-${question.result!.grading?.revisions}`}
      question={question}
      onChange={() => router.refresh()}
    />
  );
}
