import type { MaterialRef } from "@/features/materials/types";

export const BLOCK_TYPES = {
  text: "讲解",
  key_point: "要点",
  example: "例题",
  pitfall: "常见错误",
  diagram: "图示",
  code: "代码",
} as const;

export type BlockType = keyof typeof BLOCK_TYPES;

export type BlockContent = {
  title: string;
  content: string;
  /** 例题的分步解答，其他类型为空 */
  steps: string[];
};

export type LessonBlock = BlockContent & {
  id: string;
  type: BlockType;
  /** 参考的资料；以前生成的课程没有这一项 */
  refs?: MaterialRef[];
  /** 被替换掉的旧版本，最新的在最后 */
  history: BlockContent[];
};

export const REWRITE_MODES = {
  another: "换个讲法",
  detail: "讲得更细",
  example: "多举一个例子",
} as const;
export type RewriteMode = keyof typeof REWRITE_MODES;
