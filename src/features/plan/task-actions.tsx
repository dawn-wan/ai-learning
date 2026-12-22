"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";

export function StartTask({
  id,
  started,
  primary,
}: {
  id: string;
  started: boolean;
  primary: boolean;
}) {
  const router = useRouter();
  const { run, busy, error, setError } = useAction();
  return (
    <>
      <Button
        variant={primary ? "primary" : "secondary"}
        disabled={busy}
        onClick={async () => {
          const r = await run(
            () => call<{ url: string | null }>(`/api/daily-tasks/${id}/start`, "POST"),
            { refresh: false },
          );
          if (r?.url) router.push(r.url);
          else if (r) {
            setError("这项内容已经做完了");
            router.refresh();
          }
        }}
      >
        {started ? "继续" : "开始"}
      </Button>
      {error && <span className="w-full text-sm text-bad">{error}</span>}
    </>
  );
}

export function PlanButton({ goalId, children }: { goalId: string; children: string }) {
  const { run, busy, error } = useAction();
  return (
    <>
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => run(() => call(`/api/goals/${goalId}/plan`, "POST"))}
      >
        {children}
      </Button>
      {error && <span className="text-sm text-bad">{error}</span>}
    </>
  );
}
