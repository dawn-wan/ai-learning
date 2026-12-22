import type { ReactNode } from "react";
import { MathMarkdown } from "@/components/math-markdown";
import { showMath, Stem } from "@/features/questions/question-body";
import { answerText } from "@/features/questions/rules";
import type { QuestionRow } from "@/features/questions/service";
import { isSubjective } from "@/features/questions/types";

type Question = Pick<
  QuestionRow,
  "type" | "stem" | "options" | "answer" | "steps" | "rubric" | "maxScore"
>;

/** 题面。space：给解答题留出手写的位置。 */
export function SheetQuestion({
  number,
  note,
  question: q,
  space,
  children,
}: {
  number: number;
  note: string;
  question: Question;
  space: boolean;
  children?: ReactNode;
}) {
  return (
    <li className="mb-5 break-inside-avoid" data-testid="sheet-question">
      <div className="flex gap-2">
        <span className="leading-7 font-medium tabular-nums">{number}.</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-7 text-muted">{note}</p>
          <Stem>{q.stem}</Stem>
          {q.options.length > 0 && (
            <ul className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2 print:grid-cols-2">
              {q.options.map((o) => (
                <li key={o.key} className="flex gap-2">
                  <span className="leading-7">{o.key}.</span>
                  <MathMarkdown className="min-w-0 flex-1">{o.text}</MathMarkdown>
                </li>
              ))}
            </ul>
          )}
          {space && <div aria-hidden className={isSubjective(q.type) ? "h-56" : "h-6"} />}
          {children}
        </div>
      </div>
    </li>
  );
}

/** 答案和解析，集中放在最后，从新的一页开始。 */
export function SheetAnswers({
  list,
}: {
  list: { number: number; question: Question; extra?: ReactNode }[];
}) {
  return (
    <section className="mt-10 break-before-page" data-testid="sheet-answers">
      <h2 className="mb-4 text-lg font-semibold">答案和解析</h2>
      <ol className="flex flex-col gap-5">
        {list.map(({ number, question: q, extra }) => (
          <li key={number} className="flex gap-2">
            <span className="leading-7 font-medium tabular-nums">{number}.</span>
            <div className="min-w-0 flex-1">
              {extra}
              {answerText(q.answer) && (
                <div className="flex gap-2">
                  <span className="leading-7 font-medium whitespace-nowrap">答案：</span>
                  <MathMarkdown className="min-w-0 flex-1">
                    {showMath(answerText(q.answer))}
                  </MathMarkdown>
                </div>
              )}
              {q.steps.map((s, i) => (
                <MathMarkdown key={i} className="mt-1">
                  {s}
                </MathMarkdown>
              ))}
              {q.rubric.length > 0 && (
                <ul className="mt-2 text-sm text-muted">
                  {q.rubric.map((r) => (
                    <li key={r.id} className="flex gap-2">
                      <span className="leading-7 whitespace-nowrap">{r.score} 分</span>
                      <MathMarkdown className="min-w-0 flex-1">{r.point}</MathMarkdown>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export const flag = (v: string | string[] | undefined, fallback: boolean) =>
  v === undefined ? fallback : v === "1";

export const SHEET_NOTE = "题目由 AI 生成，不是历年真题";
