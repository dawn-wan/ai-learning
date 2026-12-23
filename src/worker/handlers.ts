import { writeSummary } from "@/features/analysis/summary";
import { explainAsk } from "@/features/asks/service";
import { draftBlueprint } from "@/features/exams/blueprints";
import { prepareExam } from "@/features/exams/paper";
import { gradeExam } from "@/features/exams/service";
import { generateLesson, rewriteBlock } from "@/features/lessons/service";
import { importMaterial } from "@/features/materials/service";
import { buildSyllabus, importOutline } from "@/features/syllabus/build";
import { generateQuestionsJob } from "@/features/questions/service";
import { diagnoseMistake } from "@/features/mistakes/sync";
import { readPhoto } from "@/features/photos/read";
import { gradeAttemptJob } from "@/features/practice/grading";
import { prepareSession } from "@/features/practice/service";
import { recheckQuestion } from "@/features/questions/reports";
import { AppError } from "@/lib/errors";
import type { JobHandlers } from "./types";

export const handlers: JobHandlers = {
  async demo({ input, report }) {
    for (let i = 1; i <= input.steps; i++) {
      await new Promise((r) => setTimeout(r, input.delayMs));
      if (i === input.failAt) throw new AppError(`第 ${i} 步按要求失败`);
      await report(i / input.steps, `第 ${i} / ${input.steps} 步`);
    }
    return { steps: input.steps };
  },
  syllabus_build: buildSyllabus,
  syllabus_import: importOutline,
  material_import: importMaterial,
  photo_read: readPhoto,
  ask_explain: explainAsk,
  lesson_generate: generateLesson,
  block_rewrite: rewriteBlock,
  question_generate: generateQuestionsJob,
  session_prepare: prepareSession,
  blueprint_draft: draftBlueprint,
  exam_prepare: prepareExam,
  exam_grade: gradeExam,
  grade_attempt: gradeAttemptJob,
  question_recheck: recheckQuestion,
  report_summary: writeSummary,
  mistake_diagnose: diagnoseMistake,
};
