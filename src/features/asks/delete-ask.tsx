"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";

export function DeleteAsk({ id }: { id: string }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  return (
    <>
      <Button
        variant="ghost"
        disabled={busy}
        onClick={async () => {
          if (!confirm("删除这道题和相关的对话？删除后不能恢复。")) return;
          const ok = await run(() => call(`/api/asks/${id}`, "DELETE").then(() => true), {
            refresh: false,
          });
          if (ok) router.push("/asks");
        }}
      >
        删除
      </Button>
      {error && <span className="text-sm text-bad">{error}</span>}
    </>
  );
}
