import { z } from "zod";
import { dataBlock, defineTask } from "../task";
import { SAFETY_RULE } from "./safety";

const DEMO_MODULES: Record<string, string[]> = {
  方程与不等式: ["一元一次方程", "一元二次方程", "一元一次不等式"],
  函数: ["函数的概念", "一次函数", "二次函数"],
  数列: ["数列的概念", "等差数列", "等比数列"],
};

type SyllabusRevision = { modules: SyllabusModule[]; feedback: string };

const syllabusModuleSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().max(500),
  weight: z.number().min(0),
  pointCount: z.number().int().min(1).max(40),
});

export type SyllabusModule = z.infer<typeof syllabusModuleSchema>;

export const syllabusModules = defineTask({
  name: "syllabus_modules",
  task: "syllabus_build",
  version: 4,
  maxOutputTokens: 3500,
  schema: z.object({
    modules: z.array(syllabusModuleSchema).min(1).max(15),
  }),
  instructions: `你是课程设计专家。为学习目标划分模块。
要求：
- 模块之间不重叠，合起来覆盖目标需要的全部内容，按学习的先后顺序排列。
- description 用一两句话说明模块的范围和重点，只写大纲，不展开具体知识点。
- 如果提供了上版大纲和修改意见，按意见调整相关模块，保留其余内容；将用户明确增补、排除或强调的范围体现在模块说明中。
- weight 是该模块在考试中的分值占比（百分数）；不是考试时，表示重要程度占比。合计 100。
- pointCount 是该模块应拆成多少个知识点。一个知识点大约 10～40 分钟能学完，能单独出题考查。一门完整的考试科目合计通常 60～200 个，小目标按实际需要减少。
- 考试类目标以最新的官方考试大纲或课程标准为准，不要加入已经删除的内容。
- 只划分知识内容。不要设「题型专项」「综合模拟」「应试策略」这类模块，练习和模拟由系统另外安排。
- ${SAFETY_RULE}`,
  prompt: (i: { spec: string; revision?: SyllabusRevision }) =>
    [
      dataBlock("学习目标", i.spec),
      ...(i.revision
        ? [dataBlock("上版大纲", i.revision.modules), dataBlock("修改意见", i.revision.feedback)]
        : []),
    ].join("\n"),
  mock: ({ revision }) =>
    revision
      ? {
          modules: revision.modules.map((m, i) =>
            i === 0 ? { ...m, description: `演示调整：${revision.feedback.slice(0, 480)}` } : m,
          ),
        }
      : {
          modules: Object.entries(DEMO_MODULES).map(([name, points], i) => ({
            name,
            description: `演示内容：${name}`,
            weight: [40, 35, 25][i],
            pointCount: points.length,
          })),
        },
});

export const syllabusPoints = defineTask({
  name: "syllabus_points",
  task: "syllabus_build",
  version: 4,
  schema: z.object({
    points: z
      .array(
        z.object({
          name: z.string().min(1),
          description: z.string(),
          requirement: z.string(),
          importance: z.number().int().min(1).max(5),
          estMinutes: z.number().int().min(5).max(120),
        }),
      )
      .min(1)
      .max(50),
  }),
  instructions: `你是课程设计专家。把指定模块拆成知识点。
要求：
- 每个知识点 10～40 分钟能学完，能单独出题考查；太大的拆开，太碎的合并。
- 按已确认的模块说明生成，遵守其中的范围、排除项和重点。
- 按学习顺序排列。不要写属于其他模块的内容。
- name 用简短的纯文字，不要写公式，例如写「正弦型函数的图像变换」。
- description 用一两句话说明包含什么；requirement 说明要达到的程度，例如「理解」「能计算」「能在综合题中应用」。
- importance 为 1～5，5 表示最常考或最关键。
- 考试类目标以现行课程标准为准，旧教材里有、现行标准已删除的内容不要写。拿不准是否已删除的，在 description 里注明「需核对是否在考查范围内」。
- 不要写做题策略、复盘方法、书写规范这类无法单独出题考查的条目。
- ${SAFETY_RULE}`,
  prompt: (i: {
    spec: string;
    module: { name: string; description: string; pointCount: number };
    otherModules: string[];
  }) =>
    [
      dataBlock("学习目标", i.spec),
      dataBlock("要拆分的模块", i.module),
      dataBlock("其他模块（不要重复它们的内容）", i.otherModules),
      `大约拆成 ${i.module.pointCount} 个知识点。`,
    ].join("\n"),
  mock: ({ module }) => ({
    points: (DEMO_MODULES[module.name] ?? [`${module.name}基础`, `${module.name}应用`]).map(
      (name, i) => ({
        name,
        description: `演示内容：${name}的定义、性质和基本用法`,
        requirement: "理解概念，能完成基本计算",
        importance: 5 - i,
        estMinutes: 20,
      }),
    ),
  }),
});

export const syllabusEdges = defineTask({
  name: "syllabus_edges",
  task: "syllabus_build",
  version: 1,
  // 实测 113 个知识点约 100 秒，200 个会更久
  timeoutMs: 300_000,
  schema: z.object({
    edges: z
      .array(
        z.object({
          from: z.string(),
          to: z.string(),
          confidence: z.number().min(0).max(1),
        }),
      )
      .max(600),
  }),
  instructions: `你是课程设计专家。给出知识点之间的前置关系：from 没学会，就学不懂 to。
要求：
- 只写直接、必要的前置，不写「有点关系」的；每个知识点一般 0～3 个前置。
- from 和 to 使用给出的编号。不要形成循环。
- confidence 是你对这条关系的把握，0～1。`,
  prompt: (i: { points: { code: string; name: string; module: string }[] }) =>
    dataBlock("知识点", i.points.map((p) => `${p.code} ${p.name}（${p.module}）`).join("\n")),
  mock: ({ points }) => ({
    edges: points
      .slice(1)
      .flatMap((p, i) =>
        points[i].module === p.module
          ? [{ from: points[i].code, to: p.code, confidence: 0.9 }]
          : [],
      ),
  }),
});

export const syllabusExtract = defineTask({
  name: "syllabus_extract",
  task: "syllabus_build",
  version: 1,
  schema: z.object({
    modules: z.array(
      z.object({
        name: z.string().min(1),
        points: z.array(
          z.object({
            name: z.string().min(1),
            description: z.string(),
            requirement: z.string(),
            quote: z.string().min(1),
          }),
        ),
      }),
    ),
  }),
  instructions: `从用户提供的考试大纲或目录中提取模块和知识点。
要求：
- 只提取原文里有的内容，不要补充。
- quote 必须是原文中连续的一段，逐字照抄，用来核对出处；不超过 80 字。
- 一条要求里包含多个能单独考查的内容时，拆成多个知识点。
- 忽略页眉页脚、说明性文字和题目示例。
- 如果给出了已有模块，含义相同时直接使用已有的模块名。`,
  prompt: (i: { subject: string; existingModules: string[]; text: string }) =>
    [
      `科目：${i.subject}`,
      dataBlock("已有模块", i.existingModules),
      dataBlock("大纲原文", i.text),
    ].join("\n"),
  // 演示模型把「# 标题」当模块，其余每行当一个知识点
  mock: ({ text }) => {
    const modules: { name: string; points: object[] }[] = [];
    for (const line of text.split("\n").map((l) => l.trim())) {
      if (!line) continue;
      if (line.startsWith("#") || !modules.length) {
        modules.push({ name: line.replace(/^#+\s*/, ""), points: [] });
        if (line.startsWith("#")) continue;
      }
      modules.at(-1)!.points.push({
        name: line.slice(0, 30),
        description: line,
        requirement: "",
        quote: line,
      });
    }
    return { modules };
  },
});
