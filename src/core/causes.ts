/** 错因分类。每一类对应不同的后续训练，见设计文档 5.6。 */
export const CAUSES = {
  concept: "概念不清",
  method: "方法不会",
  reading: "审题失误",
  careless: "计算或拼写失误",
  prerequisite: "前置知识缺失",
  expression: "表达不规范",
  time: "时间不够或放弃",
} as const;

export type Cause = keyof typeof CAUSES;
export const CAUSE_KEYS = Object.keys(CAUSES) as [Cause, ...Cause[]];
