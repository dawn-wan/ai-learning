"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, cn, Field, Input, Loading, Notice, Textarea } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";
import { GoalForm } from "./goal-form";
import type { clarifyGoal } from "./service";
import type { GoalSpec } from "./spec";

type Clarified = Awaited<ReturnType<typeof clarifyGoal>>;

const EXAMPLES = ["2027 年高考数学考到 120 分", "三个月学会 React", "通过英语六级"];

const EMPTY: GoalSpec = {
  type: "exam",
  title: "",
  subject: "",
  examName: null,
  examVariant: null,
  examDate: null,
  targetScore: null,
  totalScore: null,
  currentLevel: "",
  dailyMinutes: 60,
  studyDays: [1, 2, 3, 4, 5, 6, 7],
  detailLevel: "normal",
  notes: "",
};

/** 三步：一句话目标 → 澄清问题 → 核对目标卡片。 */
export function GoalWizard() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [clarified, setClarified] = useState<Clarified>();
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [draft, setDraft] = useState<GoalSpec>();
  const { run, busy, error } = useAction();

  if (draft) {
    return (
      <>
        <p className="mb-4 text-sm text-muted">核对一下，每一项都可以改。确认后开始生成知识点。</p>
        <GoalForm
          initial={draft}
          submitLabel="确认并生成学习内容"
          busy={busy}
          error={error}
          onSubmit={async (spec) => {
            const r = await run(() => call<{ id: string }>("/api/goals", "POST", spec), {
              refresh: false,
            });
            if (r) router.push(`/goals/${r.id}`);
          }}
        />
      </>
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
              <legend className="mb-2 font-medium">{q.question}</legend>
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
          const r = await run(() => call<Clarified>("/api/goals/clarify", "POST", { text }), {
            refresh: false,
          });
          if (r) {
            setAnswers({});
            setClarified(r);
          }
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
