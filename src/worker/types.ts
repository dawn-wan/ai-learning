import type { QuestionType } from "@/features/questions/types";
import type { Range } from "@/features/analysis/stats";
import type { RewriteMode } from "@/features/lessons/blocks";

/** 所有后台任务的类型和入参。新增任务时在这里登记，并在 handlers.ts 里实现。 */
export type JobInputs = {
  /** 演示任务：用来检查队列和进度是否正常 */
  demo: { steps: number; delayMs: number; failAt?: number };
  syllabus_build: { goalId: string };
  syllabus_import: { goalId: string; text: string };
  /** 解析导入的资料 */
  material_import: { materialId: string };
  /** 解答用户录入的题目 */
  ask_explain: { askId: string };
  /** 识别作答或题目的照片 */
  photo_read: { photoId: string };
  lesson_generate: { lessonId: string };
  question_generate: {
    goalId: string;
    kpId: string;
    type: QuestionType;
    difficulty: number;
    count: number;
  };
  /** 给练习里空缺的位置出题 */
  session_prepare: { sessionId: string };
  /** AI 起草考试蓝图 */
  blueprint_draft: { goalId: string };
  /** 给卷子里空缺的位置出题 */
  exam_prepare: { sessionId: string };
  /** 批改整张卷子，分析错因，写点评 */
  exam_grade: { sessionId: string };
  grade_attempt: { attemptId: string; appeal: string };
  report_summary: { goalId: string; days: Range };
  mistake_diagnose: { mistakeId: string };
  question_recheck: { reportId: string };
  block_rewrite: { lessonId: string; blockId: string; mode: RewriteMode };
};

export type JobType = keyof JobInputs;

export type JobContext<T extends JobType> = {
  jobId: string;
  userId: string;
  input: JobInputs[T];
  /** 更新进度，progress 为 0～1 */
  report: (progress: number, stage: string) => Promise<void>;
};

/** 处理函数必须可以重复执行：worker 崩溃后，任务会从头再跑一次。 */
export type JobHandlers = {
  [T in JobType]: (ctx: JobContext<T>) => Promise<Record<string, unknown> | void>;
};
