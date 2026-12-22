export const TASK_TYPES = {
  exam: "模考",
  stage: "阶段小测",
  review: "复习",
  mistake: "错题强化",
  relearn: "回看讲解",
  practice: "专项练习",
  lesson: "新课",
} as const;
export type TaskType = keyof typeof TASK_TYPES;

export type TaskPayload = {
  lessonId?: string;
  cardIds?: string[];
  mistakeIds?: string[];
  kpIds?: string[];
  blueprintId?: string;
};
