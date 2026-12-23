"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { JobProgress } from "@/components/job-progress";
import { MathMarkdown } from "@/components/math-markdown";
import { Badge, Button, Card, cn, Notice, PageHeader } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { PLACEMENT } from "@/core/placement";
import { Stem } from "@/features/questions/question-body";
import { QUESTION_TYPES } from "@/features/questions/types";
import { TutorButton } from "@/features/tutor/tutor-panel";
import { call } from "@/lib/client";
import { AnswerInput, isAnswered } from "./answer-input";
import { QuestionResult, scoreTone } from "./question-result";
import type { PracticeQuestion, PracticeSession } from "./service";
import type { StudentAnswer } from "./types";

/** 做题页，所有练习模式共用。一次显示一题，提交后立即看到结果。 */
export function PracticeView({ initial, photo }: { initial: PracticeSession; photo: boolean }) {
  const router = useRouter();
  const [session, setSession] = useState(initial);
  const firstOpen = initial.questions.findIndex((q) => !q.result);
  const [chosen, setIndex] = useState(Math.max(0, firstOpen));
  const { run, busy, error } = useAction();
  const url = `/api/practice-sessions/${session.id}`;
  const reload = async () => {
    const next = await run(() => call<PracticeSession>(url), { refresh: false });
    if (next) setSession(next);
  };

  // 摸底一次一题，做完自动到下一题，全部结束后再看对错
  const placement = session.mode === "placement";
  const open = session.questions.findIndex((x) => !x.result);
  const index = placement ? Math.max(0, open) : chosen;
  const answered = session.questions.filter((x) => x.result).length;
  const finish = async () => {
    const ok = await run(() => call(`${url}/finish`, "POST"), { refresh: false });
    if (ok) router.push(`/practice/${session.id}/result`);
  };

  if (session.status === "preparing") {
    return (
      <>
        <PageHeader title={session.title} description={placement && `已完成 ${answered} 题`} />
        {session.jobId ? (
          <JobProgress jobId={session.jobId} label="准备题目" onDone={reload} />
        ) : (
          <Notice tone="bad">没有找到出题任务，请重新创建练习。</Notice>
        )}
        {placement && answered > 0 && (
          <Button variant="ghost" className="mt-4" disabled={busy} onClick={finish}>
            不等了，直接看结果
          </Button>
        )}
      </>
    );
  }

  const { questions } = session;
  const q = questions[index];
  if (placement) {
    return (
      <>
        <PageHeader
          title={session.title}
          description={`已完成 ${answered} 题，最多 ${PLACEMENT.max} 题。不会的直接跳过，结果会更准。`}
        />
        {open >= 0 ? (
          <Card>
            <QuestionPanel
              photo={photo}
              key={q.id}
              sessionId={session.id}
              question={q}
              placement
              onSession={setSession}
              onChange={reload}
            />
          </Card>
        ) : (
          <Notice>测完了，看看结果。</Notice>
        )}
        {error && (
          <div className="mt-4">
            <Notice tone="bad">{error}</Notice>
          </div>
        )}
        <Button
          className="mt-4"
          variant={open >= 0 ? "ghost" : "primary"}
          disabled={busy || !answered}
          onClick={finish}
        >
          {open >= 0 ? "提前结束" : "查看结果"}
        </Button>
      </>
    );
  }
  return (
    <>
      <PageHeader
        title={session.title}
        description={`已完成 ${answered} / ${questions.length} 题`}
      />
      <nav aria-label="题目" className="mb-4 flex flex-wrap gap-2">
        {questions.map((x, i) => {
          const graded = x.result?.status === "graded";
          return (
            <button
              key={x.id}
              type="button"
              aria-label={`第 ${i + 1} 题`}
              aria-current={i === index ? "step" : undefined}
              onClick={() => setIndex(i)}
              className={cn(
                "size-10 rounded-lg text-sm font-medium tabular-nums",
                i === index && "outline-2 outline-offset-2 outline-accent",
                !x.result && "bg-sunken text-muted",
                x.result && !graded && "bg-accent-soft text-accent",
                graded &&
                  {
                    good: "bg-good-soft text-good",
                    warn: "bg-warn-soft text-warn",
                    bad: "bg-bad-soft text-bad",
                  }[scoreTone(x.result!.score!, x.maxScore)],
              )}
            >
              {i + 1}
            </button>
          );
        })}
      </nav>
      <Card>
        <QuestionPanel
          photo={photo}
          key={`${q.id}-${q.result?.status ?? "open"}`}
          sessionId={session.id}
          question={q}
          onSession={setSession}
          onChange={reload}
        />
      </Card>
      {error && (
        <div className="mt-4">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}
      <div className="mt-4 flex flex-wrap justify-between gap-2">
        {q.result && index < questions.length - 1 ? (
          <Button onClick={() => setIndex(index + 1)}>下一题</Button>
        ) : (
          <span />
        )}
        <Button
          variant={answered === questions.length ? "primary" : "ghost"}
          disabled={busy || !answered}
          onClick={() => {
            const left = questions.length - answered;
            if (!left || confirm(`还有 ${left} 题没做，确定结束这次练习？`)) finish();
          }}
        >
          结束并查看结果
        </Button>
      </div>
    </>
  );
}

function QuestionPanel({
  photo,
  sessionId,
  question: q,
  placement = false,
  onSession,
  onChange,
}: {
  photo: boolean;
  sessionId: string;
  question: PracticeQuestion;
  placement?: boolean;
  onSession: (s: PracticeSession) => void;
  onChange: () => void;
}) {
  const draftKey = `draft:${sessionId}:${q.id}`;
  const [answer, setAnswer] = useState<StudentAnswer | null>(null);
  const latest = useRef(answer);
  useEffect(() => {
    latest.current = answer;
  }, [answer]);
  const started = useRef(0);
  const { run, busy, error } = useAction();

  useEffect(() => {
    started.current = Date.now();
    // 恢复没提交的草稿。放在挂载后读取，避免和服务端渲染的内容不一致
    const saved = q.result ? null : localStorage.getItem(draftKey);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved) setAnswer(JSON.parse(saved));
  }, [draftKey, q.result]);

  const update = (v: StudentAnswer) => {
    setAnswer(v);
    localStorage.setItem(draftKey, JSON.stringify(v));
  };
  const submit = async (v: StudentAnswer) => {
    const next = await run(
      () =>
        call<PracticeSession>(`/api/practice-sessions/${sessionId}/answers`, "POST", {
          questionId: q.id,
          answer: v,
          durationMs: Date.now() - started.current,
        }),
      { refresh: false },
    );
    if (next) {
      localStorage.removeItem(draftKey);
      onSession(next);
    }
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted">
        <Badge>{QUESTION_TYPES[q.type]}</Badge>
        <span>
          {q.maxScore} 分 · 难度 {q.difficulty} · AI 生成
        </span>
        {q.verifyStatus === "doubtful" && <Badge tone="warn">答案待核对</Badge>}
      </div>
      <Stem className="mb-5">{q.stem}</Stem>
      {q.result ? (
        <QuestionResult sessionId={sessionId} question={q} onChange={onChange} />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (isAnswered(answer)) submit(answer);
          }}
        >
          <AnswerInput
            question={q}
            value={answer}
            onChange={update}
            disabled={busy}
            photo={photo}
          />
          {q.hints.length > 0 && (
            <ol className="mt-4 flex flex-col gap-2">
              {q.hints.map((h, i) => (
                <li key={i} className="rounded-lg bg-warn-soft px-4 py-3 text-sm">
                  <MathMarkdown>{`提示 ${i + 1}：${h}`}</MathMarkdown>
                </li>
              ))}
            </ol>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || !isAnswered(answer)}>
              {busy ? "提交中" : "提交"}
            </Button>
            {!placement && q.hintLevel < 2 && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={async () => {
                  const next = await run(
                    () =>
                      call<PracticeSession>(`/api/practice-sessions/${sessionId}/hint`, "POST", {
                        questionId: q.id,
                      }),
                    { refresh: false },
                  );
                  if (next) onSession(next);
                }}
              >
                {q.hintLevel ? "再给一条提示" : "给点提示"}
              </Button>
            )}
            {!placement && (
              <TutorButton
                target={{
                  context: { sessionId, questionId: q.id },
                  draft: () => latest.current,
                  onHint: onChange,
                }}
              />
            )}
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (placement || confirm("看答案后这道题记 0 分，确定吗？")) {
                  submit({ kind: "giveup" });
                }
              }}
            >
              {placement ? "不会，跳过" : "不会，看答案"}
            </Button>
          </div>
          {error && (
            <div className="mt-4">
              <Notice tone="bad">{error}</Notice>
            </div>
          )}
        </form>
      )}
    </>
  );
}
