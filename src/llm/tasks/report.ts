import { z } from "zod";
import { dataBlock, defineTask } from "../task";

export const reportSummary = defineTask({
  name: "report_summary",
  task: "report_summary",
  version: 1,
  schema: z.object({
    overview: z.string().min(1),
    suggestions: z.array(z.string().min(1)).min(1).max(4),
  }),
  instructions: `你是学生的老师，根据统计结果写一段学习总结。统计已经由程序算好，你只负责讲清楚。
要求：
- overview：三到五句话，对学生说话。先说进步或做得好的地方，再说最需要注意的问题以及它和错因的关系。
- suggestions：2～4 条具体建议，每条一句话，说清楚先做什么。
- 数字只能照抄统计结果里的，用阿拉伯数字。不要自己计算差值、比例、倍数，不要预测分数，不要给出统计里没有的题数或分钟数。
- 作答很少时，直接说数据还不够，结论只供参考。
- 语气平实，不夸张，不批评。`,
  prompt: (i: { goal: string; stats: string }) =>
    [dataBlock("学习目标", i.goal), dataBlock("统计结果", i.stats)].join("\n"),
  mock: ({ stats }) => {
    const [, answers = "", , ...rest] = stats.split("\n");
    const weak = rest.find((l) => l.startsWith("优先要补"));
    return {
      overview: `演示总结：这段时间${answers}。`,
      suggestions: [
        weak ? `先补${weak.split("：")[1].split("，")[0]}，再做错题强化。` : "继续按每日计划学习。",
      ],
    };
  },
});
