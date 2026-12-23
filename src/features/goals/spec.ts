import { z } from "zod";

export const GOAL_TYPES = { exam: "考试", skill: "技能", knowledge: "知识" } as const;
export const DETAIL_LEVELS = { brief: "简洁", normal: "适中", detailed: "详细" } as const;

export const isGaokao = (text: string) => /高考/.test(text);

/** 高考各卷别题型、分值不同，必须问清。选项不全时用户可以自己填。 */
export const GAOKAO_VARIANTS = ["新课标 I 卷", "新课标 II 卷", "北京卷", "天津卷", "上海卷"];

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式应为 YYYY-MM-DD");

export const goalSpecSchema = z
  .object({
    type: z.enum(["exam", "skill", "knowledge"]),
    title: z.string().trim().min(1, "请填写目标名称").max(80),
    subject: z.string().trim().min(1, "请填写科目").max(80),
    examName: z.string().trim().max(80).nullable(),
    examVariant: z.string().trim().max(80).nullable(),
    examDate: dateString.nullable(),
    /** 不是考试的目标希望完成的日期，只用来估算时间够不够 */
    deadline: dateString.nullable(),
    targetScore: z.number().positive().nullable(),
    totalScore: z.number().positive().nullable(),
    currentLevel: z.string().trim().min(1, "请描述当前水平").max(500),
    dailyMinutes: z.number().int().min(10, "每天至少 10 分钟").max(720, "每天最多 720 分钟"),
    studyDays: z
      .array(z.number().int().min(1).max(7))
      .min(1, "每周至少选一天")
      .transform((d) => [...new Set(d)].sort()),
    detailLevel: z.enum(["brief", "normal", "detailed"]),
    notes: z.string().trim().max(1000),
  })
  .superRefine((v, ctx) => {
    if (v.type !== "exam") return;
    const need = (ok: unknown, path: string, message: string) => {
      if (!ok) ctx.addIssue({ code: "custom", path: [path], message });
    };
    need(v.examName, "examName", "请填写考试名称");
    need(v.examDate, "examDate", "请填写考试日期");
    need(v.targetScore, "targetScore", "请填写目标分");
    need(v.totalScore, "totalScore", "请填写满分");
    if (v.targetScore && v.totalScore) {
      need(v.targetScore <= v.totalScore, "targetScore", "目标分不能超过满分");
    }
    if (isGaokao(`${v.examName}${v.title}`)) {
      need(v.examVariant, "examVariant", "高考必须选择卷别，不同卷别的题型和考查范围不同");
    }
  });

/** limits：安全检查给出的限定范围，由服务器写入，用户提交的会被忽略 */
export type GoalSpec = z.infer<typeof goalSpecSchema> & { limits?: string };

/** 给提示词用的目标说明，只含和内容生成有关的字段。 */
export function describeSpec(s: GoalSpec): string {
  return [
    `目标：${s.title}`,
    `类型：${GOAL_TYPES[s.type]}`,
    `科目：${s.subject}`,
    s.examName && `考试：${s.examName}${s.examVariant ? `（${s.examVariant}）` : ""}`,
    s.targetScore && `目标分：${s.targetScore} / ${s.totalScore}`,
    `当前水平：${s.currentLevel}`,
    `讲解详细程度：${DETAIL_LEVELS[s.detailLevel]}`,
    s.notes && `其他要求：${s.notes}`,
    s.limits && `安全要求：${s.limits}`,
  ]
    .filter(Boolean)
    .join("\n");
}
