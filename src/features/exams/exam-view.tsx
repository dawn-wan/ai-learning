"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { JobProgress } from "@/components/job-progress";
import { Badge, Button, Card, cn, Notice, PageHeader } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { AnswerInput, isAnswered } from "@/features/practice/answer-input";
import { Stem } from "@/features/questions/question-body";
import { QUESTION_TYPES } from "@/features/questions/types";
import { call } from "@/lib/client";
import type { ExamState } from "./service";
import { clock, useCountdown } from "./use-countdown";
import { useDrafts, type SaveState } from "./use-drafts";

/** 考试页：准备卷子 → 考前说明 → 作答。交卷后转到报告。 */
export function ExamView({ initial, photo }: { initial: ExamState; photo: boolean }) {
  const router = useRouter();
  const [exam, setExam] = useState(initial);
  const { run, busy, error } = useAction();
  const url = `/api/exams/${exam.id}`;

  if (exam.status === "running") return <Paper exam={exam} photo={photo} />;
  return (
    <>
      <PageHeader title={exam.title} description="模拟考试" />
      {exam.status === "preparing" ? (
        exam.jobId ? (
          <JobProgress
            jobId={exam.jobId}
            label="准备卷子"
            onDone={async () => {
              const next = await run(() => call<ExamState>(url), { refresh: false });
              if (next) setExam(next);
            }}
          />
        ) : (
          <Notice tone="bad">没有找到出题任务，请放弃这张卷子后重新组卷。</Notice>
        )
      ) : (
        <Card>
          <dl className="flex flex-wrap gap-x-10 gap-y-3">
            {[
              ["题数", `${exam.count} 题`],
              ["满分", `${exam.totalScore} 分`],
              ["时长", `${exam.durationMin} 分钟`],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="text-xl font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <ul className="mt-4 list-disc pl-5 text-sm leading-7">
            <li>开始后由服务器计时，不能暂停。关掉页面或断网，时间照样走。</li>
            <li>作答会自动保存，刷新或换个窗口打开都能接着做。</li>
            <li>考试中没有提示、解析和对错，交卷后一起看。</li>
            <li>时间到会自动交卷。没有作答的题记 0 分。</li>
          </ul>
          <Button
            className="mt-5"
            disabled={busy}
            onClick={async () => {
              const next = await run(() => call<ExamState>(`${url}/start`, "POST"), {
                refresh: false,
              });
              if (next) setExam(next);
            }}
          >
            开始考试
          </Button>
        </Card>
      )}
      <Button
        variant="ghost"
        className="mt-4"
        disabled={busy}
        onClick={async () => {
          if (!confirm("放弃后这张卷子会删除，出好的题留在题库里。确定放弃？")) return;
          const ok = await run(() => call(url, "DELETE"), { refresh: false });
          if (ok) router.push(`/exams?goal=${exam.goalId}`);
        }}
      >
        放弃这张卷子
      </Button>
      {error && (
        <div className="mt-4">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}
    </>
  );
}

const SAVE_TEXT: Record<SaveState, string> = {
  saved: "已保存",
  saving: "正在保存",
  offline: "连不上服务器，作答已存在本机，会自动重试",
};
/** 剩余时间少于这个值时提醒 */
const HURRY_MS = 5 * 60_000;

function Paper({ exam, photo }: { exam: ExamState; photo: boolean }) {
  const router = useRouter();
  const { questions } = exam;
  const url = `/api/exams/${exam.id}`;
  const [index, setIndex] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const { run, busy, error, setError } = useAction();
  const q = questions[index];

  const leave = useCallback(() => {
    localStorage.removeItem(`exam:${exam.id}`);
    router.replace(`/exams/${exam.id}/report`);
  }, [exam.id, router]);
  const { drafts, state, update, flush } = useDrafts(exam.id, exam.drafts, leave);

  /** 把停留时间记到当前题上 */
  const since = useRef(0);
  const tick = useCallback(
    (id: string) => {
      const now = performance.now();
      const spent = now - since.current;
      since.current = now;
      update(id, (d) => ({ ...d, durationMs: d.durationMs + spent }), true);
    },
    [update],
  );
  useEffect(() => {
    since.current = performance.now();
    const save = () => tick(q.id);
    const timer = setInterval(save, 15_000);
    // 关闭或刷新前先记下时间，没发出去的部分从本机存储恢复
    window.addEventListener("pagehide", save);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [q.id, tick]);

  /** auto：时间到，没存上的作答也不能再等 */
  const submit = async (auto: boolean) => {
    setFinishing(true);
    tick(q.id);
    const saved = await flush();
    if (!saved && !auto) {
      setError("还有作答没有保存到服务器，请等网络恢复后再交卷。");
      return setFinishing(false);
    }
    const ok = await run(() => call(`${url}/submit`, "POST"), { refresh: false });
    if (ok) leave();
    else setFinishing(false);
  };
  const { left, sync } = useCountdown(exam.remainingMs!, () => submit(true));

  // 电脑睡眠、断网或长时间在后台之后，以服务器的剩余时间为准
  useEffect(() => {
    const resync = async () => {
      if (document.visibilityState !== "visible") return;
      const next = await call<ExamState>(url).catch(() => null);
      if (next?.status === "submitted") leave();
      else if (next?.remainingMs != null) sync(next.remainingMs);
    };
    void resync();
    const timer = setInterval(resync, 60_000);
    document.addEventListener("visibilitychange", resync);
    window.addEventListener("online", resync);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resync);
      window.removeEventListener("online", resync);
    };
  }, [url, sync, leave]);

  const go = (i: number) => {
    tick(q.id);
    setIndex(i);
  };
  const answered = (id: string) => isAnswered(drafts[id]?.answer ?? null);
  const empty = questions.filter((x) => !answered(x.id)).length;
  const flagged = questions.filter((x) => drafts[x.id]?.flagged).length;
  const hurry = left < HURRY_MS;
  const locked = finishing || left === 0;
  const sections = [...Map.groupBy(questions, (x) => x.section).entries()];

  return (
    <>
      <div className="sticky top-0 z-10 -mx-4 mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-bg px-4 py-3 md:-mx-8 md:px-8">
        <div className="min-w-0">
          <h1 className="truncate font-semibold">{exam.title}</h1>
          <p
            className={cn("text-xs", state === "offline" ? "text-bad" : "text-muted")}
            data-testid="save-state"
          >
            {SAVE_TEXT[state]}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span
            role="timer"
            aria-label="剩余时间"
            className={cn("text-xl font-semibold tabular-nums", hurry && "text-bad")}
          >
            {clock(left)}
          </span>
          <Button
            disabled={locked || busy}
            onClick={() => {
              const text = [
                empty && `还有 ${empty} 题没有作答`,
                flagged && `标记了 ${flagged} 题`,
              ].filter(Boolean);
              if (
                confirm(`${text.length ? `${text.join("，")}。` : ""}交卷后不能再修改，确定交卷？`)
              )
                void submit(false);
            }}
          >
            交卷
          </Button>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {hurry && !locked ? "剩余时间不到 5 分钟" : ""}
      </p>
      {left === 0 && (
        <div className="mb-4">
          <Notice>时间到，正在交卷。</Notice>
        </div>
      )}
      {error && (
        <div className="mb-4">
          <Notice tone="bad">
            {error}
            <Button
              variant="secondary"
              className="ml-3 text-fg"
              disabled={busy}
              onClick={() => submit(left === 0)}
            >
              重新交卷
            </Button>
          </Notice>
        </div>
      )}

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted">
          <Badge>{QUESTION_TYPES[q.type]}</Badge>
          <span>
            第 {index + 1} / {questions.length} 题 · {q.score} 分
          </span>
          <Button
            variant="ghost"
            className="ml-auto"
            aria-pressed={!!drafts[q.id]?.flagged}
            disabled={locked}
            onClick={() => update(q.id, (d) => ({ ...d, flagged: !d.flagged }))}
          >
            {drafts[q.id]?.flagged ? "取消标记" : "标记，回头再看"}
          </Button>
        </div>
        <Stem className="mb-5">{q.stem}</Stem>
        <AnswerInput
          question={q}
          value={drafts[q.id]?.answer ?? null}
          disabled={locked}
          photo={photo}
          note="作答自动保存"
          onChange={(v) => update(q.id, (d) => ({ ...d, answer: isAnswered(v) ? v : null }))}
        />
        <div className="mt-6 flex justify-between gap-2">
          <Button variant="secondary" disabled={!index || locked} onClick={() => go(index - 1)}>
            上一题
          </Button>
          <Button
            variant="secondary"
            disabled={index === questions.length - 1 || locked}
            onClick={() => go(index + 1)}
          >
            下一题
          </Button>
        </div>
      </Card>

      <Card className="mt-4">
        <h2 className="mb-3 font-semibold">答题卡</h2>
        {sections.map(([name, list]) => (
          <div key={name} className="mb-4 last:mb-0">
            <p className="mb-2 text-sm text-muted">{name}</p>
            <nav aria-label={name} className="flex flex-wrap gap-2">
              {list.map((x) => {
                const i = questions.indexOf(x);
                const done = answered(x.id);
                const mark = !!drafts[x.id]?.flagged;
                return (
                  <button
                    key={x.id}
                    type="button"
                    aria-label={`第 ${i + 1} 题，${done ? "已作答" : "未作答"}${mark ? "，已标记" : ""}`}
                    aria-current={i === index ? "step" : undefined}
                    onClick={() => go(i)}
                    className={cn(
                      "relative size-10 rounded-lg text-sm font-medium tabular-nums",
                      done ? "bg-accent text-on-accent" : "bg-sunken text-muted",
                      i === index && "outline-2 outline-offset-2 outline-accent",
                    )}
                  >
                    {i + 1}
                    {mark && (
                      <span
                        aria-hidden
                        className="absolute -top-1 -right-1 size-3 rounded-full border-2 border-surface bg-warn"
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        ))}
        <p className="mt-3 text-xs text-muted">
          深色为已作答，右上角圆点为已标记。已作答 {questions.length - empty} / {questions.length}{" "}
          题
        </p>
      </Card>
    </>
  );
}
