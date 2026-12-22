"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { startTransition, useOptimistic } from "react";
import { Button, ButtonLink } from "@/components/ui";

/** 打印页顶部的选项，不会出现在打印结果里。 */
export function PrintBar({
  options,
  back,
}: {
  options: { key: string; label: string; on: boolean }[];
  back: string;
}) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  // 勾选立即生效，不等页面返回
  const [shown, toggle] = useOptimistic(options, (list, key: string) =>
    list.map((o) => (o.key === key ? { ...o, on: !o.on } : o)),
  );
  return (
    <div className="mb-8 rounded-xl border border-line bg-surface p-4 print:hidden">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
        {shown.map((o) => (
          <label key={o.key} className="flex min-h-10 items-center gap-2">
            <input
              type="checkbox"
              checked={o.on}
              onChange={() => {
                const next = new URLSearchParams(params);
                next.set(o.key, o.on ? "0" : "1");
                startTransition(() => {
                  toggle(o.key);
                  router.replace(`${path}?${next}`, { scroll: false });
                });
              }}
            />
            {o.label}
          </label>
        ))}
        <span className="ml-auto flex gap-2">
          <ButtonLink variant="secondary" href={back}>
            返回
          </ButtonLink>
          <Button onClick={() => window.print()}>打印或存为 PDF</Button>
        </span>
      </div>
      <p className="mt-2 text-xs text-muted">
        存为 PDF：在打印窗口的「目标打印机」里选择「另存为 PDF」。
      </p>
    </div>
  );
}
