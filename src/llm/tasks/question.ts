import { z } from "zod";
import { CAUSE_KEYS, CAUSES, type Cause } from "@/core/causes";
import { checkDraft } from "@/features/questions/rules";
import { QUESTION_TYPES, type QuestionType, type VariantLevel } from "@/features/questions/types";
import { dataBlock, defineTask, materialBlock, REFS_RULE } from "../task";
import { SAFETY_RULE } from "./safety";

const draftSchema = z.object({
  stem: z.string(),
  steps: z.array(z.string()),
  options: z.array(
    z.object({
      text: z.string(),
      correct: z.boolean(),
      mistake: z.string(),
      cause: z.enum([...CAUSE_KEYS, "none"]),
    }),
  ),
  judgeAnswer: z.boolean(),
  blanks: z.array(z.array(z.string())),
  finalAnswer: z.string(),
  hints: z.array(z.string()),
  rubric: z.array(z.object({ point: z.string(), score: z.number() })),
  estSeconds: z.number(),
  relatedCodes: z.array(z.string()),
  refs: z.array(z.string()),
});
export type QuestionDraft = z.infer<typeof draftSchema>;

export type GenerateInput = {
  spec: string;
  point: { name: string; module: string; description: string; requirement: string };
  type: QuestionType;
  difficulty: number;
  count: number;
  maxScore: number;
  /** 同一知识点下已有的题干，避免重复 */
  avoid: string[];
  /** 该知识点已有多少题 */
  existingCount: number;
  related: { code: string; name: string }[];
  materials: { code: string; source: string; content: string }[];
  /** 错题强化：围绕一道做错的题出新题 */
  variant: {
    level: VariantLevel;
    stem: string;
    answer: string;
    wrongAnswer: string;
    cause: string;
    analysis: string;
  } | null;
};

const TYPE_RULES: Record<QuestionType, string> = {
  single:
    "单选题：options 给 4 个，恰好 1 个 correct 为 true。每个错误选项对应学生的一种典型错误：mistake 写清楚犯了什么错，cause 选对应分类。",
  multiple:
    "多选题：options 给 4 个，2 到 4 个 correct 为 true。错误选项同样要写 mistake 和 cause；正确选项的 mistake 写漏选它说明什么没掌握。",
  judge: "判断题：stem 是一个能明确判断对错的陈述，答案放 judgeAnswer。对和错要大致各半。",
  fill: "填空题：题干里必须有空，每个空写成 ____（四个下划线），求值的题也要写成「则 a = ____」，不能写成「求 a 的值」。blanks 按顺序给出每个空的答案，不能是 []，也不要写到 finalAnswer 里；同一个空有多种等价写法时都列出来。每个空只有唯一确定的结果，不要出开放式的空。",
  solve:
    "解答题：finalAnswer 写最终结果，简短，能和别人的结果直接比对。rubric 按步骤给分，每个评分点只考查一件事，写明做到什么算达成；方法和计算结果分成两个评分点。不要出纯证明题和需要画图的题。",
  writing:
    '写作题：stem 写清楚情境、内容要求和字数。rubric 按内容、结构、语言等方面给分，每项写明评分标准。finalAnswer 填 ""，steps 写写作思路。',
};

const VARIANT_RULES: Record<VariantLevel, string> = {
  similar: "出「同类题」：换数据和情境，解法与原题相同，正好会考到学生出错的那一步。",
  variant: "出「变式题」：改变条件或反过来问，不能只换数字，仍然要考到学生出错的那一步。",
  transfer: "出「迁移题」：把原题的方法和一个相关知识点结合起来，放到新的情境里。",
};

/** 演示题：一元一次方程，参数由题号决定，答案可以真实计算。 */
function demoEquation(n: number) {
  const a = 2 + (n % 7);
  const b = 1 + (n % 11);
  const x = 1 + (n % 9);
  return { a, b, x, tex: `$${a}x+${b}=${a * x + b}$` };
}

function demoDraft(input: GenerateInput, n: number): QuestionDraft {
  const { a, b, x, tex } = demoEquation(n);
  const label = input.variant ? `${input.point.name} · 强化` : input.point.name;
  const intro = `（演示 · ${label} · 难度 ${input.difficulty}）`;
  const c = a * x + b;
  const base: QuestionDraft = {
    stem: "",
    steps: [`移项：$${a}x=${c}-${b}=${a * x}$。`, `两边同除以 ${a}：$x=${x}$。`],
    options: [],
    judgeAnswer: false,
    blanks: [],
    finalAnswer: "",
    hints: ["先把常数项移到等号右边。", `移项后得到 $${a}x=${a * x}$。`],
    rubric: [],
    estSeconds: 60,
    relatedCodes: [],
    refs: input.materials.slice(0, 1).map((m) => m.code),
  };
  const wrong = (text: string, mistake: string, cause: Cause) => ({
    text,
    correct: false,
    mistake,
    cause,
  });
  switch (input.type) {
    case "single":
      return {
        ...base,
        stem: `${intro}方程 ${tex} 的解是`,
        options: [
          { text: `$x=${x}$`, correct: true, mistake: "", cause: "none" },
          wrong(`$x=${x + 20}$`, "移项时没有变号", "method"),
          wrong(`$x=${a * x}$`, "忘记除以未知数的系数", "careless"),
          wrong(`$x=-${x}$`, "把解的符号弄反了", "concept"),
        ],
      };
    case "multiple":
      return {
        ...base,
        stem: `${intro}下列方程中，解为 $x=${x}$ 的有`,
        options: [
          { text: tex, correct: true, mistake: "漏掉了需要移项的方程", cause: "careless" },
          {
            text: `$1x+${b}=${x + b}$`,
            correct: true,
            mistake: "漏掉了系数为 1 的方程",
            cause: "careless",
          },
          wrong(`$${a}x+${b}=${c + a}$`, "没有把解代入验证", "method"),
          wrong(`$1x+${b}=${x + b + 1}$`, "没有把解代入验证", "method"),
        ],
      };
    case "judge": {
      const correct = n % 2 === 0;
      return {
        ...base,
        stem: `${intro}方程 ${tex} 的解是 $x=${correct ? x : x + 1}$。`,
        judgeAnswer: correct,
      };
    }
    case "fill":
      return {
        ...base,
        stem: `${intro}方程 ${tex} 的解是 $x=$ ____ 。`,
        blanks: [[String(x)]],
      };
    case "solve":
      return {
        ...base,
        stem: `${intro}解方程 ${tex}，写出步骤。`,
        finalAnswer: `x=${x}`,
        rubric: [
          { point: `正确移项，得到 ${a}x=${a * x}`, score: input.maxScore / 2 },
          { point: `求出 x=${x}`, score: input.maxScore / 2 },
        ],
        estSeconds: 180,
      };
    case "writing":
      return {
        ...base,
        stem: `${intro}第 ${n + 1} 题：用不少于 50 字说明解方程 ${tex} 时每一步的依据。`,
        steps: ["先说明移项的依据，再说明系数化为 1 的依据。"],
        rubric: [
          { point: "说明了移项的依据", score: input.maxScore / 2 },
          { point: "说明了两边同除以系数的依据", score: input.maxScore / 2 },
        ],
        estSeconds: 600,
      };
  }
}

export const questionGenerate = defineTask({
  name: "question_generate",
  task: "question_generate",
  version: 5,
  timeoutMs: 240_000,
  schema: z.object({ questions: z.array(draftSchema).min(1).max(10) }),
  // 有能用的就收下，不能用的由出题流水线淘汰；全都不能用才要求修正
  check: ({ questions }, { type, maxScore }) => {
    const problems = questions.map((q) => checkDraft(q, type, maxScore));
    return problems.every((p) => typeof p === "string")
      ? `要的是${QUESTION_TYPES[type]}，${problems.map((p, i) => `第 ${i + 1} 题：${p}`).join("；")}。${TYPE_RULES[type]}`
      : null;
  },
  instructions: `你是资深命题老师。按要求出题，每道题都必须正确、无歧义、条件完整。
步骤：先构思题干，再在 steps 里完整解一遍，根据解出来的结果填写答案。解不出或答案不唯一的题要换掉。
字段说明：
- stem：题干。不写题号、分值和「选择正确的一项」之类的套话。不能依赖图片。
- steps：分步解析，每步说明做什么和为什么。
- hints：恰好 2 条。第 1 条只给思路方向；第 2 条给关键步骤，但不能直接说出答案。
- estSeconds：该水平学生的预计用时（秒）。
- relatedCodes：除本知识点外还用到的知识点编号，只能从给出的列表里选，没有就给空数组。
- cause 可选：${CAUSE_KEYS.map((k) => `${k}（${CAUSES[k]}）`).join("、")}；正确选项填 none。
- ${REFS_RULE}
- 用不到的字段：数组给 []，文字给 ""，judgeAnswer 给 false。
其他要求：
- 解析和提示里不要用 A、B、C、D 指代选项，因为选项顺序会被打乱；也不要出「以上都对」这类选项。
- 参考资料里的例题和习题不要原样照搬，要换数据或情境；题干必须自己完整，不能写「根据资料」。
- 不要照搬真题，不要写成某年某卷的题。
- 几道题之间、和已有的题之间，考查角度或情境要有区别。
- ${SAFETY_RULE}`,
  prompt: (i: GenerateInput) =>
    [
      dataBlock("学习目标", i.spec),
      dataBlock("知识点", i.point),
      dataBlock("其他知识点", i.related.map((r) => `${r.code} ${r.name}`).join("\n")),
      dataBlock("已有的题干（不要重复）", i.avoid),
      ...materialBlock(i.materials),
      ...(i.variant
        ? [
            dataBlock("学生做错的原题", {
              题干: i.variant.stem,
              正确答案: i.variant.answer,
              学生作答: i.variant.wrongAnswer,
              错因: i.variant.cause,
              分析: i.variant.analysis,
            }),
            VARIANT_RULES[i.variant.level],
          ]
        : []),
      TYPE_RULES[i.type],
      `难度 ${i.difficulty}（1 最基础，3 是考试中等题，5 是压轴题）。`,
      ...(i.type === "solve" || i.type === "writing"
        ? [`满分 ${i.maxScore} 分，rubric 各项分值合计必须等于 ${i.maxScore}。`]
        : []),
      `出 ${i.count} 道${QUESTION_TYPES[i.type]}，每道都必须是${QUESTION_TYPES[i.type]}，不能换成别的题型。`,
    ].join("\n"),
  mock: (input) => ({
    questions: Array.from({ length: input.count }, (_, k) =>
      demoDraft(input, input.existingCount + k),
    ),
  }),
});

const solutionSchema = z.object({
  reasoning: z.string(),
  answerable: z.boolean(),
  problem: z.string(),
  choices: z.array(z.string()),
  judge: z.boolean(),
  blanks: z.array(z.string()),
  finalAnswer: z.string(),
});
export type Solution = z.infer<typeof solutionSchema>;

export const questionSolve = defineTask({
  name: "question_solve",
  task: "question_solve",
  version: 1,
  timeoutMs: 240_000,
  schema: solutionSchema,
  instructions: `你是严谨的解题者。独立解答这道题，用来检验题目是否正确。
- reasoning：先完整推理和计算，算完再验算一遍。
- answerable：条件矛盾、条件不足、有歧义，或没有恰好符合题型要求的答案时填 false，并在 problem 里说明；否则填 true，problem 填 ""。
- 单选和多选：choices 填选项字母，只填你确定正确的。
- 判断：judge 填 true 或 false。
- 填空：blanks 按顺序填每个空的结果，只写结果。
- 解答：finalAnswer 只写最终结果。
- 用不到的字段：数组给 []，文字给 ""，judge 给 false。
不要猜出题人的意图去凑答案，解出什么就写什么。`,
  prompt: (i: {
    type: QuestionType;
    stem: string;
    options: { key: string; text: string }[];
    blankCount: number;
    /** 有人质疑题目时的理由 */
    doubt: string;
  }) =>
    [
      `题型：${QUESTION_TYPES[i.type]}${i.blankCount ? `，共 ${i.blankCount} 个空` : ""}`,
      dataBlock("题干", i.stem),
      ...(i.options.length
        ? [dataBlock("选项", i.options.map((o) => `${o.key}. ${o.text}`).join("\n"))]
        : []),
      ...(i.doubt
        ? [dataBlock("有人对这道题提出疑问，请核实是否成立，不要直接采信", i.doubt)]
        : []),
    ].join("\n"),
  mock: ({ stem, options }): Solution => {
    const solve = (s: string) => {
      const m = /(\d+)x\+(\d+)=(\d+)/.exec(s);
      return m ? (Number(m[3]) - Number(m[2])) / Number(m[1]) : NaN;
    };
    const claimed = Number(/x=(-?\d+)\$/.exec(stem)?.[1]);
    const x = solve(stem);
    return {
      reasoning: "演示：移项，再除以系数。",
      answerable: true,
      problem: "",
      choices: options
        .filter((o) => (Number.isNaN(x) ? solve(o.text) === claimed : o.text === `$x=${x}$`))
        .map((o) => o.key),
      judge: claimed === x,
      blanks: [String(x)],
      finalAnswer: `x=${x}`,
    };
  },
});

export const answerEquivalence = defineTask({
  name: "answer_equivalence",
  task: "answer_equivalence",
  version: 1,
  schema: z.object({ equivalent: z.boolean() }),
  instructions: `判断「作答」和「标准答案」作为这道题的答案是否等价。
- 写法、单位、语序不同，但意思或数值相同，算等价。
- 数值不同、范围不同、缺少必要部分、含义有出入，不算等价。
- 只判断给出的作答，不要补全或替学生修正。`,
  prompt: (i: { question: string; expected: string[]; actual: string }) =>
    [
      dataBlock("题目", i.question),
      dataBlock("标准答案", i.expected),
      dataBlock("作答", i.actual),
    ].join("\n"),
  mock: () => ({ equivalent: false }),
});
