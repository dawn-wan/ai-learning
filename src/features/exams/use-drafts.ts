"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchApp, toLogin } from "@/lib/client";
import type { ExamDraft } from "./types";

type Drafts = Record<string, ExamDraft>;
export type SaveState = "saved" | "saving" | "offline";

const DEBOUNCE_MS = 500;
const RETRY_MS = 3000;
const EMPTY: ExamDraft = { answer: null, durationMs: 0, flagged: false };

/**
 * 考试作答的保存：改动先放进待发队列和本机存储，再合并发给服务器。
 * 断网时留在队列里自动重试；刷新页面后，没发出去的部分从本机存储恢复。
 */
export function useDrafts(examId: string, initial: Drafts, onOver: () => void) {
  const key = `exam:${examId}`;
  const [drafts, setDrafts] = useState(initial);
  const [state, setState] = useState<SaveState>("saved");
  const latest = useRef(initial);
  const pending = useRef<Drafts>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sending = useRef<Promise<void>>(undefined);
  const over = useRef(onOver);
  /** 稍后再发一次。放在 ref 里，flush 才能安排自己的重试 */
  const retry = useRef<() => void>(undefined);

  const persist = useCallback(() => {
    if (Object.keys(pending.current).length) {
      localStorage.setItem(key, JSON.stringify(pending.current));
    } else {
      localStorage.removeItem(key);
    }
  }, [key]);

  /** 把队列里的改动发出去，返回是否全部保存。同一时间只有一个请求，保证先后顺序。 */
  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    while (sending.current) await sending.current;
    const batch = { ...pending.current };
    const answers = Object.entries(batch).map(([questionId, d]) => ({
      questionId,
      ...d,
      durationMs: Math.round(d.durationMs),
    }));
    if (!answers.length) return true;
    setState("saving");
    const send = async () => {
      let status = 0;
      try {
        const res = await fetchApp(`/api/exams/${examId}/answers`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ answers }),
        });
        status = res.status;
      } catch {
        // 断网，稍后重试
      }
      if (status === 200 || status === 409) {
        // 发送期间又改过的题留在队列里
        for (const [id, d] of Object.entries(batch)) {
          if (pending.current[id] === d) delete pending.current[id];
        }
        persist();
        if (status === 409) return over.current();
      }
      // 登录过期：答案已经存在本机，登录回来后会继续保存
      if (status === 401) {
        persist();
        return toLogin();
      }
      const left = Object.keys(pending.current).length > 0;
      setState(status !== 200 ? "offline" : left ? "saving" : "saved");
      if (left) {
        timer.current = setTimeout(
          () => retry.current?.(),
          status === 200 ? DEBOUNCE_MS : RETRY_MS,
        );
      }
    };
    sending.current = send().finally(() => (sending.current = undefined));
    await sending.current;
    return !Object.keys(pending.current).length;
  }, [examId, persist]);
  useEffect(() => {
    over.current = onOver;
    retry.current = flush;
  });

  const update = useCallback(
    (id: string, change: (d: ExamDraft) => ExamDraft, quiet = false) => {
      const next = change(latest.current[id] ?? EMPTY);
      latest.current = { ...latest.current, [id]: next };
      pending.current[id] = next;
      setDrafts(latest.current);
      persist();
      if (!quiet) setState("saving");
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, DEBOUNCE_MS);
    },
    [flush, persist],
  );

  useEffect(() => {
    // 上次没来得及发出去的改动。放在挂载后读取，避免和服务端渲染的内容不一致
    const saved = localStorage.getItem(key);
    if (saved) {
      pending.current = { ...JSON.parse(saved), ...pending.current };
      latest.current = { ...latest.current, ...pending.current };
      setDrafts(latest.current);
      void flush();
    }
    const online = () => void flush();
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
      clearTimeout(timer.current);
    };
  }, [key, flush]);

  return { drafts, state, update, flush };
}
