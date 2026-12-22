import type { Cause } from "@/core/causes";

export const QUESTION_TYPES = {
  single: "单选题",
  multiple: "多选题",
  judge: "判断题",
  fill: "填空题",
  solve: "解答题",
  writing: "写作题",
} as const;
export type QuestionType = keyof typeof QUESTION_TYPES;
export const QUESTION_TYPE_KEYS = Object.keys(QUESTION_TYPES) as [QuestionType, ...QuestionType[]];

/** 练习时的默认分值，考试按蓝图另算。 */
export const DEFAULT_SCORE: Record<QuestionType, number> = {
  single: 5,
  multiple: 6,
  judge: 5,
  fill: 5,
  solve: 12,
  writing: 20,
};

export const isSubjective = (type: QuestionType) => type === "solve" || type === "writing";

export type QuestionOption = {
  key: string;
  text: string;
  /** 选了这个错误选项说明犯了什么错；正确选项为空 */
  mistake: string;
  cause: Cause | null;
};

export type QuestionAnswer =
  | { kind: "choice"; keys: string[] }
  | { kind: "judge"; value: boolean }
  /** 每个空可以有多种写法 */
  | { kind: "fill"; blanks: string[][] }
  /** 解答题的最终结果；写作题为空 */
  | { kind: "text"; final: string };

export type RubricItem = { id: string; point: string; score: number };

/** verified：独立解题一致；doubtful：第二次才一致，只用于练习；voided：确认有误，不再使用 */
export type VerifyStatus = "verified" | "doubtful" | "voided";

export const VARIANT_LEVELS = { similar: "同类题", variant: "变式题", transfer: "迁移题" } as const;
export type VariantLevel = keyof typeof VARIANT_LEVELS;

/** 填空题的空，写作四个或更多下划线。 */
export const BLANK = /_{4,}/g;
