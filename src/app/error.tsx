"use client";

import { Button, EmptyState } from "@/components/ui";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <EmptyState title="页面出错了" action={<Button onClick={reset}>重试</Button>}>
      {error.message || "请重试；如果一直出现，请检查数据库和后台任务是否在运行。"}
    </EmptyState>
  );
}
