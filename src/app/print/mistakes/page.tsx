import type { Metadata } from "next";
import { MathMarkdown } from "@/components/math-markdown";
import { EmptyState } from "@/components/ui";
import { CAUSES } from "@/core/causes";
import { getDb } from "@/db";
import { listMistakes, mistakeFilter } from "@/features/mistakes/service";
import { studentAnswerText, studyDate } from "@/features/mistakes/sync";
import { PrintBar } from "@/features/print/print-bar";
import { flag, SHEET_NOTE, SheetAnswers, SheetQuestion } from "@/features/print/sheet";
import { QUESTION_TYPES } from "@/features/questions/types";
import { getCurrentUserId } from "@/lib/current-user";

export const metadata: Metadata = { title: { absolute: "错题本" } };

const MAX = 300;

export default async function PrintMistakesPage({ searchParams }: PageProps<"/print/mistakes">) {
  const userId = await getCurrentUserId();
  const query = await searchParams;
  const filter = mistakeFilter.parse(query);
  const [list, today] = await Promise.all([
    listMistakes(userId, filter, MAX),
    studyDate(getDb(), userId, new Date()),
  ]);
  const answers = flag(query.answers, true);
  const space = flag(query.space, true);
  const back = new URLSearchParams(
    Object.entries(filter).filter((e): e is [string, string] => !!e[1]),
  );
  return (
    <>
      <PrintBar
        back={`/mistakes?${back}`}
        options={[
          { key: "answers", label: "附我的作答、错因和解析", on: answers },
          { key: "space", label: "留出作答位置", on: space },
        ]}
      />
      {!list.length ? (
        <EmptyState title="没有符合条件的错题" />
      ) : (
        <article>
          <h1 className="text-center text-xl font-semibold">错题本</h1>
          <p className="mt-2 mb-6 text-center text-sm text-muted">
            {today} · 共 {list.length} 题{list.length === MAX && "（只导出最近的，可先筛选）"} ·{" "}
            {SHEET_NOTE}
          </p>
          <ol>
            {list.map(({ mistake, question, kpName }, i) => (
              <SheetQuestion
                key={mistake.id}
                number={i + 1}
                note={`${QUESTION_TYPES[question.type]} · ${kpName}`}
                question={question}
                space={space}
              />
            ))}
          </ol>
          {answers && (
            <SheetAnswers
              list={list.map(({ mistake: m, question, answer }, i) => ({
                number: i + 1,
                question,
                extra: (
                  <>
                    <div className="flex gap-2">
                      <span className="leading-7 font-medium whitespace-nowrap">我的作答：</span>
                      <MathMarkdown className="min-w-0 flex-1">
                        {studentAnswerText(answer, question)}
                      </MathMarkdown>
                    </div>
                    {(m.cause || m.analysis) && (
                      <div className="flex gap-2">
                        <span className="leading-7 font-medium whitespace-nowrap">
                          {m.cause ? "错因：" : "备注："}
                        </span>
                        <MathMarkdown className="min-w-0 flex-1">
                          {[m.cause && CAUSES[m.cause], m.analysis].filter(Boolean).join("。")}
                        </MathMarkdown>
                      </div>
                    )}
                  </>
                ),
              }))}
            />
          )}
        </article>
      )}
    </>
  );
}
