import { z } from "zod";
import { QUESTION_TYPE_KEYS } from "@/features/questions/types";
import { dataBlock, defineTask } from "../task";

export const blueprintDraft = defineTask({
  name: "blueprint_draft",
  task: "blueprint_draft",
  version: 2,
  schema: z
    .object({
      name: z.string().min(1).max(80),
      durationMin: z.number().int().min(5).max(300),
      totalScore: z.number().positive(),
      sections: z
        .array(
          z.object({
            name: z.string().min(1).max(40),
            type: z.enum(QUESTION_TYPE_KEYS),
            scores: z.array(z.number().positive().max(100)).min(1).max(60),
            easiest: z.number().int().min(1).max(5),
            hardest: z.number().int().min(1).max(5),
          }),
        )
        .min(1)
        .max(10),
      note: z.string(),
    })
    .superRefine((v, ctx) => {
      const sum = v.sections.flatMap((s) => s.scores).reduce((a, b) => a + b, 0);
      if (Math.abs(sum - v.totalScore) > 0.01) {
        ctx.addIssue({
          code: "custom",
          path: ["totalScore"],
          message: `各题分值合计 ${sum}，和 totalScore ${v.totalScore} 不一致`,
        });
      }
    }),
  instructions: `你熟悉各类考试的试卷结构。根据学习目标写出一份模拟考试的试卷结构，学生会核对后再使用。
要求：
- 按「卷子要求」里说的来写。写真实考试时，题型、题数、每题分值、满分和时长都用真实试卷的原样，顺序也一致，不要压缩或按比例换算。
- type 只能用：single 单选，multiple 多选，judge 判断，fill 填空，solve 解答（计算、证明、简答），writing 写作。
- scores 逐题写出分值，长度就是题数。各题分值不同时按试卷顺序写，例如解答题 [13,15,15,17,17]。
- easiest 和 hardest 是这一部分最容易和最难的题的难度，1～5。
- 听力、口语、需要看图的题目前不支持，不要写进 sections，也不计入 totalScore，在 note 里说明少了哪些部分。
- note 用两三句话说明依据是哪一年的试卷结构，以及哪些地方需要学生对照官方说明核对。没有把握的必须写出来，不要编造文件名或文号。`,
  prompt: (i: {
    spec: string;
    /** 真实考试的满分；不是考试时为 null */
    totalScore: number | null;
    modules: { name: string; weight: number }[];
  }) =>
    [
      dataBlock("学习目标", i.spec),
      i.totalScore
        ? `卷子要求：这是真实考试，写出完整的一份真卷结构，满分 ${i.totalScore} 分，时长用真实的考试时长。`
        : "卷子要求：没有对应的真实考试，设计一份 40～60 分钟的综合测试，满分 100 分。",
      dataBlock("知识模块和分值占比", i.modules.map((m) => `${m.name} ${m.weight}%`).join("\n")),
    ].join("\n"),
  mock: () => ({
    name: "演示卷",
    durationMin: 30,
    totalScore: 37,
    sections: [
      { name: "单选题", type: "single", scores: [5, 5, 5], easiest: 2, hardest: 3 },
      { name: "填空题", type: "fill", scores: [5], easiest: 3, hardest: 3 },
      { name: "解答题", type: "solve", scores: [17], easiest: 3, hardest: 3 },
    ],
    note: "演示蓝图：结构是固定样例。",
  }),
});

export const examSummary = defineTask({
  name: "exam_summary",
  task: "report_summary",
  version: 1,
  schema: z.object({
    overview: z.string().min(1),
    suggestions: z.array(z.string().min(1)).min(1).max(4),
  }),
  instructions: `你是学生的老师，根据一次模拟考试的统计结果写点评。统计已经由程序算好，你只负责讲清楚。
要求：
- overview：三到五句话，对学生说话。先说考得好的部分，再说主要在哪里丢分、为什么丢分，用时有没有问题。
- suggestions：2～4 条具体建议，每条一句话。先说最值得补的知识点，再说考试中的时间分配或作答习惯。
- 数字只能照抄统计结果里的，用阿拉伯数字。不要自己计算差值、比例、倍数，不要预测真实考试的分数。
- 只有统计里写明的错因才能说，不要猜测。
- 语气平实，不夸张，不批评。`,
  prompt: (i: { goal: string; stats: string }) =>
    [dataBlock("学习目标", i.goal), dataBlock("考试统计", i.stats)].join("\n"),
  mock: ({ stats }) => ({
    overview: `演示点评：${stats.split("\n")[0]}。`,
    suggestions: ["先把这次做错的题练到会，再参加下一次模考。"],
  }),
});
