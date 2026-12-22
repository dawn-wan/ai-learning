"use client";

import { useState } from "react";
import { JobProgress } from "@/components/job-progress";
import { MathMarkdown } from "@/components/math-markdown";
import { Badge, Button, Field, Input, Notice, Textarea } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { Solution } from "@/features/questions/question-body";
import { isSubjective } from "@/features/questions/types";
import { call } from "@/lib/client";
import { TutorButton } from "@/features/tutor/tutor-panel";
import { CauseBox } from "@/features/mistakes/cause-box";
import type { PracticeQuestion } from "./service";
import { LOW_CONFIDENCE, type StudentAnswer } from "./types";

export function scoreTone(score: number, max: number) {
  return score >= max ? "good" : score > 0 ? "warn" : "bad";
}

function answerLabel(a: StudentAnswer): string {
  switch (a.kind) {
    case "choice":
      return a.keys.join("、");
    case "judge":
      return a.value ? "正确" : "错误";
    case "fill":
      return a.blanks.map((b) => b || "（空）").join("；");
    case "text":
      return a.text;
    case "giveup":
      return "看了答案，没有作答";
  }
}

/** 一道题提交后的结果：得分、逐项批改、解析，以及申诉和举报。 */
export function QuestionResult({
  sessionId,
  question: q,
  onChange,
}: {
  sessionId: string;
  question: PracticeQuestion;
  /** 批改、改分或举报后重新加载 */
  onChange: () => void;
}) {
  const r = q.result!;
  const [jobId, setJobId] = useState(r.jobId);
  const { run, busy, error } = useAction();
  const pending = r.status !== "graded";
  const regrade = async (appeal: string) => {
    const res = await run(
      () => call<{ jobId: string }>(`/api/attempts/${r.attemptId}/regrade`, "POST", { appeal }),
      { refresh: false },
    );
    if (res) setJobId(res.jobId);
    return !!res;
  };
  return (
    <div className="flex flex-col gap-4" data-testid="question-result">
      {r.voided && (
        <Notice tone="warn">这道题已作废，不计入得分和掌握度。{q.report?.resolution}</Notice>
      )}
      {jobId ? (
        <JobProgress
          jobId={jobId}
          label="批改"
          onDone={() => {
            setJobId(null);
            onChange();
          }}
        />
      ) : (
        pending && (
          <Notice tone="bad">
            批改没有完成。
            <Button
              variant="secondary"
              className="ml-3"
              disabled={busy}
              onClick={() => regrade("")}
            >
              重新批改
            </Button>
          </Notice>
        )
      )}
      {!pending && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone={scoreTone(r.score!, q.maxScore)}>
            {r.score! >= q.maxScore ? "正确" : r.score! > 0 ? "部分正确" : "错误"}
          </Badge>
          <span className="font-medium tabular-nums">
            得分 {r.score} / {q.maxScore}
          </span>
          {r.grading?.method === "user" && <Badge>手动改分</Badge>}
          {q.hintLevel > 0 && (
            <span className="text-muted">
              {q.hintLevel >= 3 ? "看了答案" : `用了 ${q.hintLevel} 级提示`}
            </span>
          )}
        </div>
      )}
      <div className="text-sm">
        <p className="mb-1 font-medium">你的作答</p>
        <MathMarkdown>{answerLabel(r.answer)}</MathMarkdown>
      </div>
      {!pending && r.grading && (
        <>
          {r.grading.confidence < LOW_CONFIDENCE && (
            <Notice tone="warn">
              这次批改把握不大，建议对照解析核对。觉得不对可以申诉或改分。
            </Notice>
          )}
          {r.grading.items.length > 0 && (
            <ul className="flex flex-col gap-2 text-sm">
              {r.grading.items.map((i, n) => (
                <li key={n} className="rounded-lg bg-bg p-3">
                  <div className="flex items-start gap-3">
                    <MathMarkdown className="flex-1">{i.point}</MathMarkdown>
                    <Badge tone={scoreTone(i.score, i.maxScore)}>
                      {i.score} / {i.maxScore}
                    </Badge>
                  </div>
                  {i.reason && (
                    <div className="mt-1 text-muted">
                      <MathMarkdown>{i.reason}</MathMarkdown>
                    </div>
                  )}
                  {i.quote && r.answer.kind === "text" && (
                    <p className="mt-1 break-words text-muted">依据：「{i.quote}」</p>
                  )}
                </li>
              ))}
            </ul>
          )}
          {r.grading.comment && <MathMarkdown>{r.grading.comment}</MathMarkdown>}
        </>
      )}
      {r.mistake && !r.voided && (
        <CauseBox
          // 分析完成后只重建这一块，不影响正在填写的举报
          key={`${r.mistake.cause}-${r.mistake.jobId}`}
          mistake={r.mistake}
          onChange={onChange}
        />
      )}
      <Solution
        {...r.solution}
        // 评分点已经在上面逐项列出
        rubric={r.grading?.items.length ? [] : r.solution.rubric}
        chosen={r.answer.kind === "choice" ? r.answer.keys : []}
      />
      {!r.voided && !jobId && (
        <Feedback question={q} onChange={onChange} regrade={regrade} busy={busy}>
          <TutorButton target={{ context: { sessionId, questionId: q.id } }} />
        </Feedback>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  );
}

function Feedback({
  question: q,
  onChange,
  regrade,
  busy,
  children,
}: {
  question: PracticeQuestion;
  onChange: () => void;
  regrade: (appeal: string) => Promise<boolean>;
  busy: boolean;
  children: React.ReactNode;
}) {
  const r = q.result!;
  const [open, setOpen] = useState<"" | "appeal" | "score" | "report">("");
  const [text, setText] = useState("");
  const [score, setScore] = useState(String(r.score ?? 0));
  const [reportJob, setReportJob] = useState<string | null>(null);
  const action = useAction();
  const canAppeal = isSubjective(q.type) && r.answer.kind === "text" && r.status === "graded";

  if (reportJob) {
    return (
      <JobProgress
        jobId={reportJob}
        label="重新校验题目"
        onDone={() => {
          setReportJob(null);
          onChange();
        }}
      />
    );
  }
  return (
    <div className="border-t border-line pt-3">
      {q.report?.status === "kept" && (
        <Notice>
          {q.report.resolution}
          <Button
            variant="secondary"
            className="ml-3"
            disabled={action.busy}
            onClick={async () => {
              const ok = await action.run(() => call(`/api/questions/${q.id}/void`, "POST"), {
                refresh: false,
              });
              if (ok) onChange();
            }}
          >
            仍然作废
          </Button>
        </Notice>
      )}
      <div className="flex flex-wrap gap-1">
        {children}
        {canAppeal && (
          <Button variant="ghost" onClick={() => setOpen(open === "appeal" ? "" : "appeal")}>
            申诉重批
          </Button>
        )}
        {r.status === "graded" && (
          <Button variant="ghost" onClick={() => setOpen(open === "score" ? "" : "score")}>
            改分
          </Button>
        )}
        <Button variant="ghost" onClick={() => setOpen(open === "report" ? "" : "report")}>
          题目有误
        </Button>
      </div>
      {open && (
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (open === "appeal") {
              if (await regrade(text)) setOpen("");
            } else if (open === "score") {
              const ok = await action.run(
                () => call(`/api/attempts/${r.attemptId}/score`, "PUT", { score: Number(score) }),
                { refresh: false },
              );
              if (ok) {
                setOpen("");
                onChange();
              }
            } else {
              const res = await action.run(
                () =>
                  call<{ jobId: string }>(`/api/questions/${q.id}/report`, "POST", {
                    reason: text,
                  }),
                { refresh: false },
              );
              if (res) setReportJob(res.jobId);
            }
          }}
        >
          {open === "score" ? (
            <Field label="实际得分">
              <Input
                type="number"
                min={0}
                max={q.maxScore}
                step="any"
                value={score}
                onChange={(e) => setScore(e.target.value)}
              />
            </Field>
          ) : (
            <Field
              label={open === "appeal" ? "哪里应该给分" : "哪里有问题"}
              hint={
                open === "report"
                  ? "会重新解题核对。确认有误后，这道题作废，也不再影响你的掌握度。"
                  : undefined
              }
            >
              <Textarea required value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          )}
          <Button type="submit" className="self-start" disabled={busy || action.busy}>
            提交
          </Button>
          {action.error && <Notice tone="bad">{action.error}</Notice>}
        </form>
      )}
    </div>
  );
}
