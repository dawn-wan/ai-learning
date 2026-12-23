import { z } from "zod";
import type { BlockType, RewriteMode } from "@/features/lessons/blocks";
import { dataBlock, defineTask, materialBlock, REFS_RULE } from "../task";
import { SAFETY_RULE } from "./safety";

const blockContent = {
  title: z.string(),
  content: z.string(),
  steps: z.array(z.string()),
};

export const lessonWrite = defineTask({
  name: "lesson_write",
  task: "lesson_write",
  version: 3,
  timeoutMs: 240_000,
  schema: z.object({
    title: z.string().min(1),
    blocks: z
      .array(
        z.object({
          type: z.enum(["text", "key_point", "example", "pitfall", "diagram", "code"]),
          ...blockContent,
          refs: z.array(z.string()),
        }),
      )
      .min(4)
      .max(20)
      // 模型偶尔写到一半就收尾，缺例题的课不能保存
      .superRefine((blocks, ctx) => {
        const count = (type: BlockType) => blocks.filter((b) => b.type === type).length;
        const need = [
          ["key_point", 1],
          ["example", 2],
          ["pitfall", 1],
        ] as const;
        for (const [type, min] of need) {
          if (count(type) < min) {
            ctx.addIssue({ code: "custom", message: `${type} 至少要有 ${min} 个，请把课写完整` });
          }
        }
        if (blocks.some((b) => b.type === "example" && !b.steps.length)) {
          ctx.addIssue({ code: "custom", message: "example 的解答要分步写在 steps 里" });
        }
      }),
  }),
  instructions: `你是经验丰富的老师，为一名自学的学生写一节课。
结构：先用一个具体问题或场景说明为什么要学，再讲清概念，然后是例题，最后是常见错误。
内容块类型：
- text：讲解，用 Markdown。一块只讲一件事，不超过 300 字。
- key_point：必须记住的结论或公式，简短。至少 1 个。
- example：例题。题目放 content，解答分步放 steps，每步说明「做什么、为什么」。至少 2 个，由易到难。
- pitfall：学生常犯的错误，写出错误做法和正确做法。至少 1 个。
- diagram：Mermaid 源码，放在 content，不加代码块标记。只在图比文字更清楚时使用。
- code：代码示例，content 是带语言标记的 Markdown 代码块。只在编程类内容中使用。
要求：
- 除 example 外，steps 给空数组。没有标题时 title 填 ""。
- 按学生的当前水平讲，用到的前置知识如果不在「已学过」里，先用一句话解释。
- 定义、公式和计算必须正确，例题写完后自己验算一遍。不确定的内容不要写。
- 不要出现需要看图才能做的题。
- ${SAFETY_RULE}
- ${REFS_RULE}`,
  prompt: (i: {
    spec: string;
    points: { name: string; description: string; requirement: string }[];
    learned: string[];
    materials: { code: string; source: string; content: string }[];
  }) =>
    [
      dataBlock("学习目标", i.spec),
      dataBlock("本课知识点", i.points),
      dataBlock("已学过", i.learned),
      ...materialBlock(i.materials),
    ].join("\n"),
  mock: ({ points, materials }) => {
    const name = points.map((p) => p.name).join("、");
    return {
      title: name,
      blocks: (
        [
          {
            type: "text",
            title: "为什么要学",
            content: `这是「${name}」的演示课程，内容是固定样例。配置真实模型后，会按你的目标和水平生成。`,
            steps: [],
          },
          {
            type: "key_point",
            title: "移项变号",
            content: "解方程 $ax+b=c$ 时，$x=\\frac{c-b}{a}$，其中 $a \\neq 0$。",
            steps: [],
          },
          {
            type: "example",
            title: "例 1",
            content: "解方程 $2x+3=11$。",
            steps: ["移项：$2x=11-3=8$。把常数移到右边，符号要改变。", "两边同除以 2：$x=4$。"],
          },
          {
            type: "example",
            title: "例 2",
            content: "解方程 $5x=20$。",
            steps: ["两边同除以 5：$x=4$。"],
          },
          {
            type: "diagram",
            title: "解题步骤",
            content: "flowchart LR\n  A[去括号] --> B[移项] --> C[合并] --> D[系数化为 1]",
            steps: [],
          },
          {
            type: "pitfall",
            title: "移项忘记变号",
            content: "错误：$2x=11+3$。正确：$2x=11-3$。",
            steps: [],
          },
        ] as const
      ).map((b, i) => ({ ...b, refs: i === 0 ? materials.slice(0, 1).map((m) => m.code) : [] })),
    };
  },
});

const MODE_TEXT: Record<RewriteMode, string> = {
  another: "换一种完全不同的讲法，例如用类比、图像或从反面说明，不要只是换措辞。",
  detail: "讲得更细，补上被省略的推理步骤，照顾基础较弱的学生。",
  example: "保留原意，补充一个新的具体例子。",
};

export const blockRewrite = defineTask({
  name: "block_rewrite",
  task: "lesson_write",
  version: 2,
  schema: z.object(blockContent),
  instructions: `你是经验丰富的老师。学生对课程中的一段不满意，请按要求重写这一段。
只改这一段，类型不变，事实和结论必须正确。例题的分步解答放 steps，其他类型 steps 给空数组。
图示类型的 content 是 Mermaid 源码，不加代码块标记。
${SAFETY_RULE}`,
  prompt: (i: {
    mode: RewriteMode;
    points: string[];
    type: BlockType;
    block: { title: string; content: string; steps: string[] };
  }) =>
    [
      `要求：${MODE_TEXT[i.mode]}`,
      `内容块类型：${i.type}`,
      dataBlock("本课知识点", i.points),
      dataBlock("原内容", i.block),
    ].join("\n"),
  mock: ({ mode, block }) => ({
    ...block,
    content: `${block.content}\n\n（演示：已按「${mode}」重写）`,
  }),
});
