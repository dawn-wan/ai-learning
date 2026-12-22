import katex from "katex";
import { normalizeMath } from "@/components/markdown-text";
import { newId } from "@/lib/id";
import type { QuestionDraft } from "@/llm/tasks/question";
import {
  BLANK,
  isSubjective,
  type QuestionAnswer,
  type QuestionOption,
  type QuestionType,
  type RubricItem,
} from "./types";

export type CheckedQuestion = {
  stem: string;
  options: QuestionOption[];
  answer: QuestionAnswer;
  steps: string[];
  hints: string[];
  rubric: RubricItem[];
  estSeconds: number;
};

/** 检查文本里的公式能否渲染，返回第一个问题。 */
export function mathProblem(text: string): string | null {
  const plain = normalizeMath(text)
    .replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`/g, "")
    .replace(/\\\$/g, "");
  const rest = plain.replace(/\$\$([\s\S]+?)\$\$|\$([^$]+?)\$/g, "");
  if (rest.includes("$")) return "公式的 $ 没有成对";
  for (const m of plain.matchAll(/\$\$([\s\S]+?)\$\$|\$([^$]+?)\$/g)) {
    try {
      katex.renderToString(m[1] ?? m[2], { throwOnError: true, strict: false });
    } catch {
      return `公式无法渲染：${(m[1] ?? m[2]).slice(0, 60)}`;
    }
  }
  return null;
}

const shuffle = <T>(list: T[]): T[] => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/** 用代码能查出的问题。返回字符串表示不合格的原因，否则返回整理好的题。 */
export function checkDraft(
  draft: QuestionDraft,
  type: QuestionType,
  maxScore: number,
): CheckedQuestion | string {
  const stem = draft.stem.trim();
  if (stem.length < 4) return "题干太短";
  if (/!\[|如图|下图|图中所示/.test(stem)) return "题目依赖图片";
  const steps = draft.steps.map((s) => s.trim()).filter(Boolean);
  if (!steps.length) return "缺少解析";
  const hints = draft.hints.map((s) => s.trim()).filter(Boolean);
  if (hints.length < 2) return "提示不足两级";

  let options: QuestionOption[] = [];
  let rubric: RubricItem[] = [];
  let answer: QuestionAnswer;

  if (type === "single" || type === "multiple") {
    const texts = draft.options.map((o) => o.text.replace(/\s+/g, ""));
    if (texts.length < 3 || texts.length > 8) return "选项数量不对";
    if (texts.some((t) => !t)) return "有空选项";
    if (new Set(texts).size !== texts.length) return "选项重复";
    if (texts.some((t) => /以上(都|均|皆|选项)|都不(对|是)/.test(t))) return "选项依赖其他选项";
    const correct = draft.options.filter((o) => o.correct).length;
    if (type === "single" && correct !== 1) return `单选题有 ${correct} 个正确选项`;
    if (type === "multiple" && correct < 2) return "多选题的正确选项少于 2 个";
    if (draft.options.some((o) => !o.correct && !o.mistake.trim())) {
      return "错误选项没有说明对应的典型错误";
    }
    // 模型给的正确选项位置有偏好，打乱后再编号
    const mixed = shuffle(draft.options);
    options = mixed.map((o, i) => ({
      key: String.fromCharCode(65 + i),
      text: o.text.trim(),
      mistake: o.mistake.trim(),
      cause: o.cause === "none" ? null : o.cause,
    }));
    answer = { kind: "choice", keys: options.filter((_, i) => mixed[i].correct).map((o) => o.key) };
  } else if (type === "judge") {
    answer = { kind: "judge", value: draft.judgeAnswer };
  } else if (type === "fill") {
    const blanks = draft.blanks.map((b) => b.map((x) => x.trim()).filter(Boolean));
    const count = stem.match(BLANK)?.length ?? 0;
    if (!count) return "填空题的题干里没有空";
    if (count !== blanks.length) return `题干有 ${count} 个空，答案有 ${blanks.length} 个`;
    if (blanks.some((b) => !b.length)) return "有的空没有答案";
    answer = { kind: "fill", blanks };
  } else {
    if (type === "solve" && !draft.finalAnswer.trim()) return "解答题没有最终结果";
    answer = { kind: "text", final: draft.finalAnswer.trim() };
  }

  if (isSubjective(type)) {
    if (!draft.rubric.length) return "缺少评分点";
    if (draft.rubric.some((r) => !r.point.trim() || r.score <= 0)) return "评分点不完整";
    const total = draft.rubric.reduce((s, r) => s + r.score, 0);
    if (Math.abs(total - maxScore) > 1e-6) return `评分点合计 ${total} 分，应为 ${maxScore} 分`;
    rubric = draft.rubric.map((r) => ({ id: newId(), point: r.point.trim(), score: r.score }));
  }

  for (const text of [
    stem,
    ...options.map((o) => o.text),
    ...options.map((o) => o.mistake),
    ...steps,
    ...hints,
    ...rubric.map((r) => r.point),
  ]) {
    const problem = mathProblem(text);
    if (problem) return problem;
  }
  return {
    stem,
    options,
    answer,
    steps,
    hints: hints.slice(0, 2),
    rubric,
    estSeconds: Math.round(Math.min(7200, Math.max(20, draft.estSeconds || 90))),
  };
}

/** 答案的文字形式，用于展示和提示词。 */
export function answerText(answer: QuestionAnswer): string {
  switch (answer.kind) {
    case "choice":
      return answer.keys.join("、");
    case "judge":
      return answer.value ? "正确" : "错误";
    case "fill":
      return answer.blanks.map((b) => b[0]).join("；");
    case "text":
      return answer.final;
  }
}
