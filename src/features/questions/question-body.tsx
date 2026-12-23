import { MathMarkdown } from "@/components/math-markdown";
import { Badge, cn } from "@/components/ui";
import { Refs } from "@/features/materials/refs";
import type { MaterialRef } from "@/features/materials/types";
import { answerText } from "./rules";
import { BLANK, type QuestionAnswer, type QuestionOption, type RubricItem } from "./types";

/** 题干。填空位置显示为带编号的空。 */
export function Stem({ children, className }: { children: string; className?: string }) {
  const count = children.match(BLANK)?.length ?? 0;
  let n = 0;
  return (
    <MathMarkdown className={className}>
      {children.replace(BLANK, () => (count > 1 ? `＿＿（${++n}）＿＿` : "＿＿＿＿"))}
    </MathMarkdown>
  );
}

/** 带答案的完整题目，用于题库和结果页。 */
export function Solution({
  options,
  answer,
  steps,
  rubric,
  refs,
  chosen = [],
}: {
  options: QuestionOption[];
  answer: QuestionAnswer;
  steps: string[];
  rubric: RubricItem[];
  refs?: MaterialRef[];
  /** 学生选的选项 */
  chosen?: string[];
}) {
  const correct = answer.kind === "choice" ? answer.keys : [];
  return (
    <div className="flex flex-col gap-4 text-sm">
      {options.length > 0 && (
        <ul className="flex flex-col gap-2">
          {options.map((o) => {
            const right = correct.includes(o.key);
            const mine = chosen.includes(o.key);
            return (
              <li
                key={o.key}
                className={cn(
                  "rounded-lg border px-3 py-2",
                  right
                    ? "border-good bg-good-soft"
                    : mine
                      ? "border-bad bg-bad-soft"
                      : "border-line",
                )}
              >
                <div className="flex items-start gap-2">
                  <span className="leading-7 font-medium">{o.key}.</span>
                  <MathMarkdown className="min-w-0 flex-1">{o.text}</MathMarkdown>
                  {right && <Badge tone="good">正确答案</Badge>}
                  {mine && <Badge tone={right ? "good" : "bad"}>你的选择</Badge>}
                </div>
                {!right && o.mistake && (
                  <div className="mt-1 text-muted">
                    <MathMarkdown>{`选它说明：${o.mistake}`}</MathMarkdown>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {answer.kind !== "choice" && answerText(answer) && (
        <div className="flex items-start gap-2">
          <span className="leading-7 font-medium whitespace-nowrap">答案：</span>
          <MathMarkdown>{showMath(answerText(answer))}</MathMarkdown>
        </div>
      )}
      <div>
        <p className="mb-1 font-medium">解析</p>
        <ol className="flex flex-col gap-2">
          {steps.map((s, i) => (
            <li key={i} className="grid grid-cols-[auto_1fr] gap-2">
              <span className="leading-7 text-muted tabular-nums">{i + 1}</span>
              <MathMarkdown>{s}</MathMarkdown>
            </li>
          ))}
        </ol>
      </div>
      {rubric.length > 0 && (
        <div>
          <p className="mb-1 font-medium">评分点</p>
          <ul className="flex flex-col gap-1">
            {rubric.map((r) => (
              <li key={r.id} className="flex gap-2">
                <MathMarkdown className="flex-1">{r.point}</MathMarkdown>
                <span className="leading-7 text-muted tabular-nums">{r.score} 分</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Refs refs={refs} />
    </div>
  );
}

/** 答案里常有不带 $ 的 LaTeX，补上才能渲染。 */
export function showMath(s: string): string {
  return !s.includes("$") && /[\\^_]/.test(s) && !/[一-鿿]/.test(s) ? `$${s}$` : s;
}
