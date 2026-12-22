"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { errorText } from "@/lib/client";

/** 执行一次操作：管理忙碌状态和错误，成功后刷新页面数据。 */
export function useAction() {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState("");

  async function run<T>(fn: () => Promise<T>, opts: { refresh?: boolean } = {}) {
    setRunning(true);
    setError("");
    try {
      const result = await fn();
      if (opts.refresh !== false) startTransition(() => router.refresh());
      return result;
    } catch (e) {
      setError(errorText(e));
      return undefined;
    } finally {
      setRunning(false);
    }
  }
  return { run, busy: running || refreshing, error, setError };
}
