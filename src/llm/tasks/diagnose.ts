import { z } from "zod";
import { CAUSE_KEYS, CAUSES } from "@/core/causes";
import { dataBlock, defineTask } from "../task";

export const errorDiagnose = defineTask({
  name: "error_diagnose",
  task: "error_diagnose",
  version: 1,
  schema: z.object({
    analysis: z.string().min(1),
    cause: z.enum(CAUSE_KEYS),
    pointCode: z.string(),
  }),
  instructions: `你是善于诊断的老师。对照正确解法，找出学生这道题错在哪一步、为什么错。
要求：
- analysis：直接对学生说，两三句话。先指出作答中具体哪里不对（引用学生写的内容），再说明正确的想法。不要说「要细心」「加强练习」这类空话。
- cause 选最根本的一类：${CAUSE_KEYS.map((k) => `${k}（${CAUSES[k]}）`).join("、")}。
- 只有计算或抄写错误、思路正确时才选 careless；用错公式或思路选 method；定义理解错选 concept；因为前置内容不会选 prerequisite。
- pointCode：问题出在哪个知识点，只能填列表里的编号。
- 作答只有结果、没有过程时，从结果反推最可能的错误，并用「可能」说明。`,
  prompt: (i: {
    stem: string;
    options: string[];
    answer: string;
    steps: string[];
    studentAnswer: string;
    /** 批改中丢分的评分点 */
    lost: string[];
    points: { code: string; name: string; role: string }[];
  }) =>
    [
      dataBlock("题目", [i.stem, ...i.options].join("\n")),
      dataBlock("正确答案", i.answer),
      dataBlock("解析", i.steps.join("\n")),
      dataBlock("学生作答", i.studentAnswer),
      ...(i.lost.length ? [dataBlock("丢分的地方", i.lost.join("\n"))] : []),
      dataBlock("知识点", i.points.map((p) => `${p.code} ${p.name}（${p.role}）`).join("\n")),
    ].join("\n"),
  mock: ({ studentAnswer, answer, points }) => ({
    analysis: `演示分析：你写的是「${studentAnswer.slice(0, 30)}」，正确结果是「${answer}」，可能是移项时没有变号。`,
    cause: "method",
    pointCode: points[0].code,
  }),
});
