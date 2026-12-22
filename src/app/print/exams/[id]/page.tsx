import type { Metadata } from "next";
import { PrintBar } from "@/features/print/print-bar";
import { loadPaper } from "@/features/print/service";
import { flag, SHEET_NOTE, SheetAnswers, SheetQuestion } from "@/features/print/sheet";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

type Props = PageProps<"/print/exams/[id]">;

/** 标题会成为 PDF 的默认文件名 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const paper = await loadPaper(await getCurrentUserId(), id).catch(() => null);
  return { title: { absolute: paper?.title ?? "导出试卷" } };
}

const NUMBERS = "一二三四五六七八九十";

export default async function PrintExamPage({ params, searchParams }: Props) {
  const { id } = await params;
  const query = await searchParams;
  const paper = await orNotFound(loadPaper(await getCurrentUserId(), id));
  const answers = flag(query.answers, true);
  const space = flag(query.space, true);
  return (
    <>
      <PrintBar
        back={`/exams/${id}/report`}
        options={[
          { key: "answers", label: "附答案和解析", on: answers },
          { key: "space", label: "留出作答位置", on: space },
        ]}
      />
      <article>
        <h1 className="text-center text-xl font-semibold">{paper.title}</h1>
        <p className="mt-2 mb-6 text-center text-sm text-muted">
          满分 {paper.total} 分 · 时长 {paper.durationMin} 分钟 · {SHEET_NOTE}
        </p>
        {paper.sections.map((s, i) => (
          <section key={s.name}>
            <h2 className="mb-3 font-semibold break-after-avoid">
              {/^[一二三四五六七八九十]+、/.test(s.name) ? "" : `${NUMBERS[i] ?? i + 1}、`}
              {s.name}（{s.questions.length} 题，共{" "}
              {s.questions.reduce((n, q) => n + q.maxScore, 0)} 分）
            </h2>
            <ol>
              {s.questions.map((q) => (
                <SheetQuestion
                  key={q.id}
                  number={q.number}
                  note={`（${q.maxScore} 分）${q.verifyStatus === "voided" ? "这道题已作废" : ""}`}
                  question={q}
                  space={space}
                />
              ))}
            </ol>
          </section>
        ))}
        {answers && (
          <SheetAnswers
            list={paper.sections.flatMap((s) =>
              s.questions.map((q) => ({ number: q.number, question: q })),
            )}
          />
        )}
      </article>
    </>
  );
}
