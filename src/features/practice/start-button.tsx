"use client";

import { useRouter } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";

/** 创建一次练习并打开它。 */
export function StartButton({
  url,
  body,
  variant,
  className,
  children,
}: {
  url: string;
  body?: unknown;
  variant?: ComponentProps<typeof Button>["variant"];
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant={variant}
        className={className}
        disabled={busy}
        onClick={async () => {
          const r = await run(() => call<{ id: string }>(url, "POST", body), { refresh: false });
          if (r) router.push(`/practice/${r.id}`);
        }}
      >
        {children}
      </Button>
      {error && <span className="text-sm text-bad">{error}</span>}
    </div>
  );
}
