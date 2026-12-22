import type { StudentAnswer } from "@/features/practice/types";

/** 考试中保存的作答，交卷前可以反复修改。 */
export type ExamDraft = {
  answer: StudentAnswer | null;
  /** 在这道题上累计的时间 */
  durationMs: number;
  flagged: boolean;
};

/** 交卷后按数据库里的作答重新算，不单独保存。 */
export type ExamStatus = "preparing" | "ready" | "running" | "submitted";
