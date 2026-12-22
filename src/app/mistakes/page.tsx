import type { Metadata } from "next";
import { Badge, ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui";
import { remainingToday, STAGES } from "@/core/strengthen";
import { getDb } from "@/db";
import { listGoals } from "@/features/goals/service";
import { findActiveJob } from "@/features/jobs/service";
import { MistakeActions, MistakeCause } from "@/features/mistakes/mistake-actions";
import { MistakeFilters } from "@/features/mistakes/mistake-filters";
import { listMistakes, mistakeFilter, mistakePoints } from "@/features/mistakes/service";
import {
  diagnoseJobKey,
  lessonForPoint,
  studentAnswerText,
  studyDate,
} from "@/features/mistakes/sync";
import { Solution, Stem } from "@/features/questions/question-body";
import { QUESTION_TYPES } from "@/features/questions/types";
import { MathMarkdown } from "@/components/math-markdown";
import { getCurrentUserId } from "@/lib/current-user";

export const metadata: Metadata = { title: "错题本" };

export default async function MistakesPage({ searchParams }: PageProps<"/mistakes">) {
  const userId = await getCurrentUserId();
  const filter = mistakeFilter.parse(await searchParams);
  const [list, goals, points, today] = await Promise.all([
    listMistakes(userId, filter),
    listGoals(userId),
    mistakePoints(userId, filter.goalId),
    studyDate(getDb(), userId, new Date()),
  ]);
  const rows = await Promise.all(
    list.map(async (r) => ({
      ...r,
      jobId: r.mistake.cause ? null : await findActiveJob(userId, diagnoseJobKey(r.mistake.id)),
      lesson: await lessonForPoint(r.mistake.goalId, r.mistake.kpId),
    })),
  );
  return (
    <>
      <PageHeader
        title="错题本"
        actions={
          rows.length > 0 && (
            <ButtonLink
              variant="secondary"
              href={`/print/mistakes?${new URLSearchParams(
                Object.entries(filter).filter((e): e is [string, string] => !!e[1]),
              )}`}
            >
              导出
            </ButtonLink>
          )
        }
      />
      <MistakeFilters
        goals={goals.map((g) => ({ id: g.id, name: g.title }))}
        points={points}
        value={filter}
      />
      {!rows.length && (
        <EmptyState
          title={points.length ? "没有符合条件的错题" : "还没有错题"}
          action={<ButtonLink href="/goals">去学习</ButtonLink>}
        >
          练习里做错的题会自动收进来，并分析错在哪里。
        </EmptyState>
      )}
      <ul className="flex flex-col gap-4">
        {rows.map(
          ({ mistake: m, question: q, answer, sessionId, kpName, goalTitle, jobId, lesson }) => (
            <li key={m.id}>
              <Card>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone={m.status === "mastered" ? "good" : "accent"}>
                    {m.status === "open" ? "待强化" : STAGES[m.stage]}
                  </Badge>
                  <Badge>{QUESTION_TYPES[q.type]}</Badge>
                  <span className="text-muted">
                    {kpName} · {goalTitle}
                  </span>
                </div>
                <Stem className="mb-3">{q.stem}</Stem>
                <div className="mb-3 text-sm">
                  <p className="font-medium">你的作答</p>
                  <MathMarkdown>{studentAnswerText(answer, q)}</MathMarkdown>
                </div>
                <MistakeCause
                  key={`${m.cause}-${m.causeSource}-${jobId}`}
                  mistake={{
                    id: m.id,
                    cause: m.cause,
                    causeSource: m.causeSource,
                    analysis: m.analysis,
                    manual: m.manual,
                    jobId,
                  }}
                />
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm text-muted">答案和解析</summary>
                  <div className="mt-3">
                    <Solution {...q} chosen={answer.kind === "choice" ? answer.keys : []} />
                  </div>
                </details>
                <MistakeActions
                  id={m.id}
                  sessionId={sessionId}
                  questionId={q.id}
                  stage={m.stage}
                  left={remainingToday(m.events, today)}
                  lessonId={lesson?.id ?? null}
                />
              </Card>
            </li>
          ),
        )}
      </ul>
    </>
  );
}
