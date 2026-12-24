"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, cn, Field, Input, Loading, Notice, Textarea } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";
import { GoalForm } from "./goal-form";
import type { clarifyGoal } from "./service";
import type { GoalSpec } from "./spec";
import type { GapWarning, previewGoal, reviseGoalOutline } from "./submit";

type Clarified = Awaited<ReturnType<typeof clarifyGoal>>;
type Outline = Awaited<ReturnType<typeof reviseGoalOutline>>;

const EXAMPLES = ["2027 年高考数学考到 120 分", "三个月学会 React", "通过英语六级"];

const EMPTY: GoalSpec = {
  type: "exam",
  title: "",
  subject: "",
  examName: null,
  examVariant: null,
  examDate: null,
  deadline: null,
  targetScore: null,
  totalScore: null,
  currentLevel: "",
  dailyMinutes: 60,
  studyDays: [1, 2, 3, 4, 5, 6, 7],
  detailLevel: "normal",
  notes: "",
};

/** 澄清目标、核对目标卡片、确认学习大纲。 */
export function GoalWizard() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [clarified, setClarified] = useState<Clarified>();
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [draft, setDraft] = useState<GoalSpec>();
  const [warning, setWarning] = useState<GapWarning>();
  const [outline, setOutline] = useState<Outline>();
  const [feedback, setFeedback] = useState("");
  const { run, busy, error, setError } = useAction();

  async function clarify(goal: string) {
    setText(goal);
    const r = await run(() => call<Clarified>("/api/goals/clarify", "POST", { text: goal }), {
      refresh: false,
    });
    if (r) {
      setAnswers({});
      setClarified(r);
    }
  }

  if (outline) {
    return (
      <Card className="flex flex-col gap-5">
        <div>
          <h2 className="text-lg font-semibold">确认学习大纲</h2>
          <p className="mt-1 text-sm text-muted">确认后，系统会按这版大纲展开知识点。</p>
        </div>
        <ol className="list-decimal space-y-3 pl-5">
          {outline.modules.map((m, i) => (
            <li key={i} className="pl-1">
              <h3 className="font-medium">{m.name}</h3>
              <p className="break-words text-sm text-muted">{m.description}</p>
              <p className="text-xs text-muted">预计 {m.pointCount} 个知识点</p>
            </li>
          ))}
        </ol>
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const revised = await run(
              () =>
                call<Outline>("/api/goals/outline", "PUT", {
                  revision: outline.revision,
                  feedback,
                }),
              { refresh: false },
            );
            if (revised) {
              setOutline(revised);
              setFeedback("");
            }
          }}
        >
          <Field label="大纲修改意见">
            <Textarea
              maxLength={1000}
              disabled={busy}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="例如增加基础概念，缩减综合应用"
            />
          </Field>
          {error && <Notice tone="bad">{error}</Notice>}
          {busy && <Loading label="正在处理大纲" />}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || !!feedback.trim()}
              onClick={async () => {
                const result = await run(
                  () => call<{ id: string }>("/api/goals", "POST", { revision: outline.revision }),
                  { refresh: false },
                );
                if (result) router.push(`/goals/${result.id}`);
              }}
            >
              没问题，开始生成
            </Button>
            <Button type="submit" variant="secondary" disabled={busy || !feedback.trim()}>
              按意见修改大纲
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setOutline(undefined);
                setFeedback("");
                setError("");
              }}
            >
              返回修改目标
            </Button>
          </div>
        </form>
      </Card>
    );
  }

  if (draft) {
    return (
      <>
        <p className="mb-4 text-sm text-muted">核对目标信息，再生成学习大纲。</p>
        <GoalForm
          initial={draft}
          submitLabel="生成学习大纲"
          busy={busy}
          error={error}
          warning={warning}
          onSubmit={async (spec, accept) => {
            setDraft(spec);
            setWarning(undefined);
            const r = await run(
              () =>
                call<Awaited<ReturnType<typeof previewGoal>>>("/api/goals/outline", "POST", {
                  spec,
                  accept,
                }),
              { refresh: false },
            );
            if (r?.warning) setWarning(r.warning);
            if (r?.outline) setOutline(r.outline);
          }}
        />
      </>
    );
  }

  if (clarified?.suggestions.length) {
    return (
      <Card className="flex flex-col gap-4">
        <p>「{text}」有点宽泛，还看不出具体要学什么。选一个接近的方向，或者返回写得更具体。</p>
        <div className="flex flex-wrap gap-2">
          {clarified.suggestions.map((s) => (
            <Button key={s} variant="secondary" disabled={busy} onClick={() => clarify(s)}>
              {s}
            </Button>
          ))}
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        {busy ? (
          <Loading label="正在分析目标" />
        ) : (
          <Button variant="ghost" className="self-start" onClick={() => setClarified(undefined)}>
            返回修改目标
          </Button>
        )}
      </Card>
    );
  }

  if (clarified) {
    return (
      <Card>
        <form
          className="flex flex-col gap-6"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await run(
              () =>
                call<GoalSpec>("/api/goals/draft", "POST", {
                  text,
                  answers: clarified.questions.flatMap((q, i) =>
                    answers[i]?.trim()
                      ? [{ field: q.field, question: q.question, answer: answers[i] }]
                      : [],
                  ),
                }),
              { refresh: false },
            );
            if (r) setDraft(r);
          }}
        >
          {clarified.questions.map((q, i) => (
            <fieldset key={i}>
              <legend className="mb-2 font-medium">
                {q.question}
                {!q.required && <span className="ml-2 text-sm text-muted">可以不答</span>}
              </legend>
              {q.options.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2">
                  {q.options.map((o) => (
                    <button
                      key={o}
                      type="button"
                      aria-pressed={answers[i] === o}
                      onClick={() => setAnswers({ ...answers, [i]: o })}
                      className={cn(
                        "min-h-10 rounded-lg border px-3 py-2 text-sm",
                        answers[i] === o
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line hover:bg-sunken",
                      )}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              )}
              <Input
                aria-label={q.question}
                required={q.required}
                type={q.field === "examDate" ? "date" : "text"}
                placeholder={q.options.length ? "或者自己填写" : ""}
                value={answers[i] ?? ""}
                onChange={(e) => setAnswers({ ...answers, [i]: e.target.value })}
              />
            </fieldset>
          ))}
          {error && <Notice tone="bad">{error}</Notice>}
          {busy ? (
            <Loading label="正在整理目标" />
          ) : (
            <div className="flex gap-2">
              <Button type="submit">下一步</Button>
              <Button variant="ghost" onClick={() => setClarified(undefined)}>
                返回修改目标
              </Button>
            </div>
          )}
        </form>
      </Card>
    );
  }

  return (
    <Card>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          await clarify(text);
        }}
      >
        <Field label="你想学什么？" hint="说清楚想达到的结果，效果更好">
          <Textarea required autoFocus value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((x) => (
            <button
              key={x}
              type="button"
              onClick={() => setText(x)}
              className="rounded-lg bg-sunken px-3 py-2 text-sm text-muted hover:text-fg"
            >
              {x}
            </button>
          ))}
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        {busy ? (
          <Loading label="正在分析目标" />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button type="submit">下一步</Button>
            <Button variant="ghost" onClick={() => setDraft({ ...EMPTY, title: text })}>
              跳过，直接填表
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}
