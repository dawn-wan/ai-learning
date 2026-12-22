"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 倒计时。剩余时间来自服务器，本地用 performance.now() 计算经过的时间，
 * 它不受系统时间影响；切回页面或网络恢复时由调用方重新同步。
 */
export function useCountdown(initialMs: number, onEnd: () => void) {
  const [left, setLeft] = useState(initialMs);
  const base = useRef<{ ms: number; at: number }>(undefined);
  const ended = useRef(false);
  const end = useRef(onEnd);
  useEffect(() => {
    end.current = onEnd;
  });

  const sync = useCallback((ms: number) => {
    base.current = { ms, at: performance.now() };
    setLeft(ms);
  }, []);

  useEffect(() => {
    base.current ??= { ms: initialMs, at: performance.now() };
    const timer = setInterval(() => {
      const { ms, at } = base.current!;
      const now = Math.max(0, ms - (performance.now() - at));
      setLeft(now);
      if (now === 0 && !ended.current) {
        ended.current = true;
        end.current();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [initialMs]);

  return { left, sync };
}

export function clock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
