import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { PlacementSummary } from "@/features/placement/placement-summary";
import { placementSummary } from "@/features/placement/service";
import { ResultItem } from "@/features/practice/result-item";
import { getSession, openExamId } from "@/features/practice/service";
import { Stem } from "@/features/questions/question-body";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export const metadata: Metadata = { title: "练习结果" };

export default async function ResultPage({ params }: PageProps<"/practice/[id]/result">) {
  const { id } = await params;
  const userId = await getCurrentUserId();
  if (await orNotFound(openExamId(userId, id))) redirect(`/exams/${id}`);
  const session = await orNotFound(getSession(userId, id));
  const exam = session.mode === "exam";
  if (session.status !== "submitted") redirect(`/practice/${id}`);
  const done = session.questions.filter((q) => q.result);
  const valid = done.filter((q) => !q.result!.voided);
  const graded = valid.filter((q) => q.result!.status === "graded");
  const score = graded.reduce((s, q) => s + q.result!.score!, 0);
  const total = graded.reduce((s, q) => s + q.maxScore, 0);
  const minutes = done.reduce((s, q) => s + q.result!.durationMs, 0) / 60_000;
  const facts = [
    ["得分", `${Math.round(score * 100) / 100} / ${total}`],
    ["得分率", total ? `${Math.round((score / total) * 100)}%` : "—"],
    ["完成", `${done.length} / ${session.questions.length} 题`],
    ["用时", minutes < 1 ? "不到 1 分钟" : `${Math.round(minutes)} 分钟`],
  ];
  const placement =
    session.mode === "placement" ? await placementSummary(userId, id, session.goalId) : null;
  return (
    <>
      <PageHeader
        title={placement ? "摸底结果" : exam ? "逐题解析" : "练习结果"}
        description={session.title}
        actions={
          <ButtonLink
            variant="secondary"
            href={
              exam
                ? `/exams/${id}/report`
                : session.lessonId
                  ? `/lessons/${session.lessonId}`
                  : `/goals/${session.goalId}`
            }
          >
            {exam ? "返回报告" : session.lessonId ? "返回课程" : "返回目标"}
          </ButtonLink>
        }
      />
      <Card className="mb-4">
        <dl className="flex flex-wrap gap-x-10 gap-y-3">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-muted">{k}</dt>
              <dd className="text-xl font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        {graded.length < valid.length && (
          <p className="mt-3 text-sm text-muted">
            还有 {valid.length - graded.length} 题在批改，得分会更新。
          </p>
        )}
      </Card>
      {placement && <PlacementSummary goalId={session.goalId} {...placement} />}
      <ol className="flex flex-col gap-4">
        {session.questions.map((q, i) => (
          <li key={q.id}>
            <Card>
              <p className="mb-2 text-sm text-muted">第 {i + 1} 题</p>
              <Stem className="mb-4">{q.stem}</Stem>
              {q.result ? (
                <ResultItem sessionId={id} question={q} />
              ) : (
                <p className="text-sm text-muted">没有作答</p>
              )}
            </Card>
          </li>
        ))}
      </ol>
    </>
  );
}
