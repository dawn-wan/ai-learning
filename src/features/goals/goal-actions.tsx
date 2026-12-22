"use client";

import { useRouter } from "next/navigation";
import { Button, ButtonLink } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";

export function GoalActions({ id, title, status }: { id: string; title: string; status: string }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  return (
    <>
      {status !== "building" && (
        <>
          <ButtonLink variant="ghost" href={`/goals/${id}/edit`}>
            修改目标
          </ButtonLink>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() =>
              run(() =>
                call(`/api/goals/${id}/archive`, "POST", { archived: status !== "archived" }),
              )
            }
          >
            {status === "archived" ? "取消归档" : "归档"}
          </Button>
        </>
      )}
      <Button
        variant="ghost"
        disabled={busy}
        onClick={async () => {
          if (!confirm(`删除「${title}」？它的课程、作答记录和错题都会一起删除，无法恢复。`))
            return;
          const ok = await run(() => call(`/api/goals/${id}`, "DELETE"), { refresh: false });
          if (ok) {
            router.push("/goals");
            router.refresh();
          }
        }}
      >
        删除
      </Button>
      {error && <span className="text-sm text-bad">{error}</span>}
    </>
  );
}
