export const MATERIAL_KINDS = {
  pdf: "PDF",
  docx: "Word",
  html: "网页",
  text: "文本",
} as const;
export type MaterialKind = keyof typeof MATERIAL_KINDS;

/** 生成的内容引用了资料的哪一页。名称存一份，资料删除后仍能显示。 */
export type MaterialRef = { materialId: string; name: string; page: number | null };

export const MAX_FILE_MB = 30;
export const ACCEPT = ".pdf,.docx,.html,.htm,.txt,.md";

export const refText = (r: { name: string; page: number | null }) =>
  r.page ? `${r.name} 第 ${r.page} 页` : r.name;
