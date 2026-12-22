"use client";

import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { Button, ButtonLink } from "@/components/ui";
import { useAction } from "@/components/use-action";
import type { Stage } from "@/core/strengthen";
import { call } from "@/lib/client";
import { TutorButton } from "@/features/tutor/tutor-panel";
import { CauseBox } from "./cause-box";

/** 错题本里的错因，改动后刷新列表。 */
export function MistakeCause({ mistake }: Pick<ComponentProps<typeof CauseBox>, "mistake">) {
  const router = useRouter();
  return <CauseBox mistake={mistake} onChange={() => router.refresh()} />;
}

export function MistakeActions({
  id,
  stage,
  left,
  lessonId,
  sessionId,
  questionId,
}: {
  id: string;
  sessionId: string;
  questionId: string;
  stage: Stage;
  /** 今天还能练几道 */
  left: number;
  lessonId: string | null;
}) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm">
      {stage === "relearn" && (
        <>
          <span className="text-muted">同类题累计错了 2 道，先回看讲解再练。</span>
          <Button
            disabled={busy}
            onClick={() => run(() => call(`/api/mistakes/${id}/relearned`, "POST"))}
          >
            我看完了，继续练
          </Button>
        </>
      )}
      {stage !== "relearn" && stage !== "done" && (
        <Button
          disabled={busy || !left}
          onClick={async () => {
            const r = await run(
              () => call<{ id: string }>("/api/mistakes/train", "POST", { ids: [id] }),
              { refresh: false },
            );
            if (r) router.push(`/practice/${r.id}`);
          }}
        >
          {left ? "强化这道题" : "今天已练够 5 道"}
        </Button>
      )}
      {lessonId && (
        <ButtonLink variant="secondary" href={`/lessons/${lessonId}`}>
          回看讲解
        </ButtonLink>
      )}
      <TutorButton target={{ context: { sessionId, questionId } }} />
      {error && <span className="text-bad">{error}</span>}
    </div>
  );
}
