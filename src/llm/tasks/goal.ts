import { z } from "zod";
import { dataBlock, defineTask } from "../task";

const goalType = z.enum(["exam", "skill", "knowledge"]);

/** 演示模型按关键词识别三类目标。 */
function demoGoal(text: string) {
  if (/高考|考研|中考|六级|四级|雅思|托福|考试|证/.test(text)) {
    const english = /英语|六级|四级|雅思|托福/.test(text);
    const gaokao = /高考/.test(text);
    return {
      type: "exam" as const,
      subject: english ? "英语" : "数学",
      examName: gaokao ? "高考" : /六级/.test(text) ? "大学英语六级" : text.slice(0, 20),
      total: gaokao ? 150 : english ? 710 : 100,
    };
  }
  if (/学会|掌握|编程|React|SQL|Excel|开发/i.test(text)) {
    return {
      type: "skill" as const,
      subject: text.replace(/.*(学会|掌握)/, "").slice(0, 20) || text.slice(0, 20),
      examName: "",
      total: 0,
    };
  }
  return { type: "knowledge" as const, subject: text.slice(0, 20), examName: "", total: 0 };
}

export const goalClarify = defineTask({
  name: "goal_clarify",
  task: "goal_clarify",
  version: 1,
  schema: z.object({
    type: goalType,
    subject: z.string(),
    examName: z.string(),
    questions: z
      .array(
        z.object({
          field: z.enum([
            "examVariant",
            "examDate",
            "targetScore",
            "currentLevel",
            "dailyMinutes",
            "scope",
            "other",
          ]),
          question: z.string().min(1),
          options: z.array(z.string()),
        }),
      )
      .max(5),
  }),
  instructions: `你是学习规划顾问。用户用一句话描述学习目标，你要识别目标类型，并提出最少的澄清问题。
类型：exam 是为了通过某个考试或达到某个分数；skill 是为了会做某件事；knowledge 是为了了解某个领域。
要求：
- 最多 5 个问题，只问会影响课程内容或进度的事；用户已经说清楚的不要再问。
- 每个问题尽量给 3～5 个简短选项，让用户点选即可；日期、分数这类没法列举的，options 给空数组。
- 考试类目标要弄清：考试日期、目标分、现有水平、每天可用时间；有不同卷别或级别时必须问（field 用 examVariant）。
- examName 填考试的正式名称，不是考试就填空字符串。subject 填科目或技能名。`,
  prompt: (i: { text: string; today: string }) =>
    `今天是 ${i.today}。\n${dataBlock("用户的目标", i.text)}`,
  mock: ({ text }) => {
    const g = demoGoal(text);
    return {
      type: g.type,
      subject: g.subject,
      examName: g.examName,
      questions: [
        ...(g.type === "exam"
          ? [
              { field: "examDate", question: "考试是哪一天？", options: [] },
              { field: "targetScore", question: "目标是多少分？", options: [] },
            ]
          : []),
        {
          field: "currentLevel",
          question: "你现在的水平怎么样？",
          options: ["零基础", "学过一些，不扎实", "基础不错，想提高"],
        },
        {
          field: "dailyMinutes",
          question: "每天能学多久？",
          options: ["30 分钟", "60 分钟", "90 分钟", "120 分钟"],
        },
      ],
    };
  },
});

export const goalFinalize = defineTask({
  name: "goal_finalize",
  task: "goal_clarify",
  version: 2,
  schema: z.object({
    type: goalType,
    title: z.string(),
    subject: z.string(),
    examName: z.string(),
    examVariant: z.string(),
    examDate: z.string(),
    deadline: z.string(),
    targetScore: z.number(),
    totalScore: z.number(),
    currentLevel: z.string(),
    dailyMinutes: z.number(),
    notes: z.string(),
  }),
  instructions: `根据用户的目标和回答，整理成一张目标卡片。
要求：
- 只填用户说过的，或能确定的事实（例如某考试的满分）；不知道的字符串填 ""，数字填 0，不要猜考试日期和分数。
- title 是简短的目标名称，例如「高考数学 120 分」。
- examDate 用 YYYY-MM-DD；用户只说了年份或月份、你不能确定具体日期时填 ""。
- deadline 只用于不是考试的目标：用户说了期限时换算成日期（YYYY-MM-DD），例如「三个月学会」就是今天往后三个月；没说期限或是考试时填 ""。
- dailyMinutes 换算成分钟。
- notes 放其他对课程有影响的要求。`,
  prompt: (i: {
    text: string;
    today: string;
    answers: { field: string; question: string; answer: string }[];
  }) =>
    `今天是 ${i.today}。\n${dataBlock("用户的目标", i.text)}\n${dataBlock("澄清问答", i.answers)}`,
  mock: ({ text, answers }) => {
    const g = demoGoal(text);
    const get = (field: string) => answers.find((a) => a.field === field)?.answer ?? "";
    const num = (s: string) => Number(s.match(/\d+(\.\d+)?/)?.[0] ?? 0);
    return {
      type: g.type,
      title: text.slice(0, 40),
      subject: g.subject,
      examName: g.examName,
      examVariant: get("examVariant"),
      examDate: get("examDate").match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? "",
      deadline: "",
      targetScore: num(get("targetScore")),
      totalScore: g.total,
      currentLevel: get("currentLevel"),
      dailyMinutes: num(get("dailyMinutes")),
      notes: "",
    };
  },
});

/** 粗略估计从现在的水平学到目标要多少小时。能不能赶上由代码计算。 */
export const goalEstimate = defineTask({
  name: "goal_estimate",
  task: "goal_clarify",
  version: 1,
  temperature: 0,
  schema: z.object({ low: z.number().min(0), high: z.number().min(0), basis: z.string() }),
  check: (r) => (r.low > r.high ? "low 不能大于 high" : null),
  instructions: `你是学习规划顾问。估计一名普通学生自学，从「当前水平」达到学习目标，还需要多少小时，包括学习、练习和复习。
- 先看现在的水平和目标差多少，只算补上差距需要的时间；已经会的不算。
- low 是学得顺利时至少需要的小时数，high 是比较稳妥的小时数。不要为了显得严格而往高了估。
- 不用考虑还剩多少天、每天学多久，由系统另外计算。
- 信息太少、没法估计时，low 和 high 都填 0。
- basis：一句话说明依据。`,
  prompt: (i: { spec: string }) => dataBlock("学习目标", i.spec),
  // 演示模型：目标名称里写了「冲刺」就当作差距很大
  mock: ({ spec }) =>
    /冲刺/.test(spec) ? { low: 200, high: 300, basis: "演示" } : { low: 0, high: 0, basis: "演示" },
});
