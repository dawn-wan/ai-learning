"use client";

import { MessageCircleQuestion, X } from "lucide-react";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { MathMarkdown } from "@/components/math-markdown";
import { Button, cn, Loading, Notice, Textarea } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { StartButton } from "@/features/practice/start-button";
import type { StudentAnswer } from "@/features/practice/types";
import { call, errorText, fetchApp } from "@/lib/client";
import type { TutorContext, TutorState } from "./service";

export type TutorTarget = {
  context: TutorContext;
  /** 正在问的那一段：课程的内容块，或解答的一步 */
  focus?: { blockId: string; label: string };
  /** 取正在写的作答，发送时才读，保证是最新的 */
  draft?: () => StudentAnswer | null;
  /** 没提交的题问过之后，提示次数会变化 */
  onHint?: () => void;
};

const keyOf = (c: TutorContext) =>
  "lessonId" in c ? c.lessonId : "askId" in c ? c.askId : `${c.sessionId}/${c.questionId}`;

const OpenTutor = createContext<(t: TutorTarget) => void>(() => {});

/** 答疑面板放在整个应用外层，同一时间只开一个，换页面后自动关闭。 */
export function TutorProvider({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [opened, setOpened] = useState<{ target: TutorTarget; path: string } | null>(null);
  const open = useCallback((target: TutorTarget) => setOpened({ target, path }), [path]);
  const target = opened?.path === path ? opened.target : null;
  return (
    <OpenTutor value={open}>
      {children}
      {target && (
        <Panel key={keyOf(target.context)} target={target} onClose={() => setOpened(null)} />
      )}
    </OpenTutor>
  );
}

export function TutorButton({
  target,
  children = "问老师",
  ...props
}: { target: TutorTarget } & Omit<ComponentProps<typeof Button>, "onClick">) {
  const open = useContext(OpenTutor);
  return (
    <Button variant="ghost" {...props} onClick={() => open(target)}>
      <MessageCircleQuestion aria-hidden className="size-4" />
      {children}
    </Button>
  );
}

type Message = { id: string; role: "user" | "assistant"; content: string };

function Panel({ target, onClose }: { target: TutorTarget; onClose: () => void }) {
  const { context } = target;
  const [state, setState] = useState<TutorState | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const [focus, setFocus] = useState(target.focus);
  const [lastTarget, setLastTarget] = useState(target);
  const [added, setAdded] = useState(false);
  const stop = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const action = useAction();
  const query = new URLSearchParams(context as Record<string, string>).toString();

  // 面板开着时又点了另一段，只换正在问的内容，对话保留
  if (lastTarget !== target) {
    setLastTarget(target);
    setFocus(target.focus);
  }

  useEffect(() => {
    call<TutorState>(`/api/tutor?${query}`)
      .then((r) => {
        setState(r);
        setMessages(r.messages);
        input.current?.focus();
      })
      .catch((e) => setError(errorText(e)));
  }, [query]);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages]);

  const send = async (question: string) => {
    const controller = new AbortController();
    stop.current = controller;
    setAsking(true);
    setError("");
    setText("");
    const id = String(performance.now());
    let answer = "";
    const show = () =>
      setMessages((m) => [
        ...m.filter((x) => x.id !== id),
        { id, role: "assistant", content: answer },
      ]);
    setMessages((m) => [...m, { id: `${id}q`, role: "user", content: question }]);
    try {
      const res = await fetchApp("/api/tutor", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          context,
          text: question,
          blockId: focus?.blockId,
          draft: target.draft?.() ?? null,
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        throw new Error((await res.json().catch(() => null))?.error ?? "提问失败，请重试");
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += value;
        show();
      }
    } catch (e) {
      if (!answer) {
        // 还没开始回答：服务器没有保存，把问题放回输入框
        setMessages((m) => m.filter((x) => x.id !== `${id}q`));
        setText(question);
      }
      if (!controller.signal.aborted) {
        setError(answer ? "回答中断了，可以再问一次。" : errorText(e));
      }
    } finally {
      setAsking(false);
      if (answer && state?.open) target.onHint?.();
      // 期间可能已经提交了作答，更新可用的操作
      void call<TutorState>(`/api/tutor?${query}`)
        .then(setState)
        .catch(() => {});
    }
  };

  const suggestions = !state
    ? []
    : "lessonId" in context
      ? ["没看懂，换个说法", "举一个具体的例子"]
      : "askId" in context
        ? ["没看懂，换个说法", "为什么要这样做？", "还有别的解法吗？"]
        : state.open
          ? ["我该从哪里入手？", "看看我写到这里有没有问题"]
          : ["我错在哪里？", "完整讲一遍这道题"];

  return (
    <aside
      role="dialog"
      aria-label="答疑"
      data-side-panel
      onKeyDown={(e) => e.key === "Escape" && !e.nativeEvent.isComposing && onClose()}
      className="fixed inset-0 z-30 flex flex-col border-line bg-surface sm:left-auto sm:w-[26rem] sm:border-l sm:shadow-xl print:hidden"
    >
      <header className="flex items-center justify-between gap-3 border-b border-line py-3 pr-2 pl-4">
        <h2 className="font-semibold">答疑</h2>
        <Button variant="ghost" aria-label="关闭答疑" className="px-2" onClick={onClose}>
          <X aria-hidden className="size-5" />
        </Button>
      </header>
      <div ref={list} className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        {state?.open && (
          <Notice tone="warn">
            这道题还没提交：每问一次等于看一条提示，最多记 2 级。老师只引导，不直接给答案。
          </Notice>
        )}
        {!state && !error && <Loading />}
        <ol aria-live="polite" className="flex flex-col gap-4">
          {messages.map((m) => (
            <li
              key={m.id}
              data-role={m.role}
              className={cn(
                "text-sm",
                m.role === "user" && "ml-8 self-end rounded-xl bg-accent-soft px-4 py-2",
              )}
            >
              <MathMarkdown>{m.content}</MathMarkdown>
            </li>
          ))}
        </ol>
        {asking && messages.at(-1)?.role === "user" && <Loading label="老师在想" />}
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
      {state && (
        <footer className="flex flex-col gap-3 border-t border-line p-4">
          {!asking && (
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="min-h-8 rounded-full border border-line px-3 text-xs hover:bg-sunken"
                  onClick={() => send(s)}
                >
                  {s}
                </button>
              ))}
              {state.drill && (
                <StartButton
                  url="/api/practice-sessions"
                  variant="ghost"
                  className="min-h-8! rounded-full! px-3! py-0! text-xs!"
                  body={{ ...state.drill, count: Math.max(3, state.drill.kpIds.length) }}
                >
                  就这个出 {Math.max(3, state.drill.kpIds.length)} 道题
                </StartButton>
              )}
              {state.canAddMistake && "questionId" in context && (
                <Button
                  variant="ghost"
                  className="min-h-8! rounded-full! px-3! py-0! text-xs!"
                  disabled={added || action.busy}
                  onClick={async () => {
                    const ok = await action.run(() => call("/api/tutor/mistake", "POST", context));
                    if (ok) setAdded(true);
                  }}
                >
                  {added ? "已加入错题本" : "加入错题本"}
                </Button>
              )}
            </div>
          )}
          {action.error && <Notice tone="bad">{action.error}</Notice>}
          {focus && (
            <p className="flex items-center gap-2 text-xs text-muted">
              <span className="truncate">正在问：{focus.label}</span>
              <button
                type="button"
                className="shrink-0 underline"
                onClick={() => setFocus(undefined)}
              >
                {"askId" in context ? "改为问整道题" : "改为问整课"}
              </button>
            </p>
          )}
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim() && !asking) void send(text.trim());
            }}
          >
            <Textarea
              ref={input}
              aria-label="问题"
              placeholder="哪里不明白？Enter 发送，Shift+Enter 换行"
              className="min-h-11 flex-1"
              rows={2}
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // 用输入法选字时的回车不能当成发送
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }}
            />
            {asking ? (
              <Button variant="secondary" onClick={() => stop.current?.abort()}>
                停止
              </Button>
            ) : (
              <Button type="submit" disabled={!text.trim()}>
                发送
              </Button>
            )}
          </form>
        </footer>
      )}
    </aside>
  );
}
