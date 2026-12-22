import type { QuestionType, VariantLevel } from "@/features/questions/types";

export const SESSION_MODES = {
  quiz: "课后小测",
  practice: "专项练习",
  mistake: "错题强化",
  review: "到期复习",
  placement: "摸底测试",
  stage: "阶段小测",
  exam: "模拟考试",
} as const;
export type SessionMode = keyof typeof SESSION_MODES;

export type SessionItem = {
  kpId: string;
  type: QuestionType;
  difficulty: number;
  questionId: string | null;
  /** 错题强化：对应的错题和要练的层级 */
  mistakeId?: string;
  level?: VariantLevel;
  /** 到期复习：对应的复习卡 */
  cardId?: string;
  /** 模考：属于哪个部分、多少分。分值按蓝图，和题目本身的满分可以不同 */
  section?: string;
  score?: number;
};

/** grading：等模型批改；failed：批改失败，可以重试 */
export type AttemptStatus = "grading" | "graded" | "failed";

export type StudentAnswer =
  | { kind: "choice"; keys: string[] }
  | { kind: "judge"; value: boolean }
  | { kind: "fill"; blanks: string[] }
  | { kind: "text"; text: string }
  /** 放弃作答，直接看答案 */
  | { kind: "giveup" };

export type GradingItem = {
  point: string;
  score: number;
  maxScore: number;
  reason: string;
  /** 作答原文中的依据 */
  quote: string;
};

/** 看过答案记为第 3 级 */
export const HINT_ANSWER = 3;

/** 低于这个把握就提示用户核对 */
export const LOW_CONFIDENCE = 0.7;
