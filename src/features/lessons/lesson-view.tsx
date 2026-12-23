"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { JobProgress } from "@/components/job-progress";
import { MathMarkdown } from "@/components/math-markdown";
import { MermaidDiagram } from "@/components/mermaid-diagram";
import { Badge, Button, ButtonLink, cn, Loading, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { Refs } from "@/features/materials/refs";
import type { MaterialRef } from "@/features/materials/types";
import { TutorButton } from "@/features/tutor/tutor-panel";
import { call, errorText } from "@/lib/client";
import { BLOCK_TYPES, REWRITE_MODES, type BlockContent, type BlockType } from "./blocks";

export type ViewBlock = BlockContent & {
  id: string;
  type: BlockType;
  canRestore: boolean;
  refs?: MaterialRef[];
};
export type Quiz = { id: string; status: string; score: number; total: number };

export function LessonView({
  id,
  ready,
  completed,
  nextId,
  blocks,
  quizzes,
}: {
  id: string;
  ready: boolean;
  completed: boolean;
  nextId: string | null;
  blocks: ViewBlock[];
  quizzes: Quiz[];
}) {
  const router = useRouter();
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const { run, busy, error: actionError } = useAction();
  const opened = useRef(false);

  // 打开课程：没生成的开始生成，同时预生成后两课
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    call<{ jobId: string | null }>(`/api/lessons/${id}/open`, "POST")
      .then((r) => setJobId(r.jobId))
      .catch((e) => {
        if (!ready) setError(errorText(e));
      });
  }, [id, ready]);

  if (!ready) {
    if (error) return <Notice tone="bad">{error}</Notice>;
    if (!jobId) return <Loading />;
    return <JobProgress jobId={jobId} label="生成课程" onDone={() => router.refresh()} />;
  }

  return (
    <div className="flex flex-col gap-8">
      {blocks.map((b) => (
        <BlockView key={b.id} lessonId={id} block={b} />
      ))}
      <QuizCard lessonId={id} quizzes={quizzes} />
      <footer className="flex flex-wrap gap-2 border-t border-line pt-6">
        <Button
          variant={completed ? "secondary" : "primary"}
          disabled={busy}
          onClick={() =>
            run(() => call(`/api/lessons/${id}/complete`, "POST", { completed: !completed }))
          }
        >
          {completed ? "已学完，点击取消" : "标记学完"}
        </Button>
        {nextId && (
          <ButtonLink variant={completed ? "primary" : "secondary"} href={`/lessons/${nextId}`}>
            下一课
          </ButtonLink>
        )}
        {actionError && <Notice tone="bad">{actionError}</Notice>}
      </footer>
    </div>
  );
}

function QuizCard({ lessonId, quizzes }: { lessonId: string; quizzes: Quiz[] }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  const last = quizzes.find((q) => q.status === "submitted");
  const open = quizzes.some((q) => q.status !== "submitted");
  return (
    <section className="rounded-xl border border-line bg-surface p-5">
      <h2 className="font-semibold">课后小测</h2>
      <p className="mt-1 text-sm text-muted">做几道题检查掌握情况，结果会计入掌握度。</p>
      {last && (
        <p className="mt-2 text-sm">
          上次得分 {last.score} / {last.total}，
          <Link href={`/practice/${last.id}/result`} className="text-accent underline">
            查看结果
          </Link>
        </p>
      )}
      <Button
        className="mt-4"
        disabled={busy}
        onClick={async () => {
          const r = await run(() => call<{ id: string }>(`/api/lessons/${lessonId}/quiz`, "POST"), {
            refresh: false,
          });
          if (r) router.push(`/practice/${r.id}`);
        }}
      >
        {open ? "继续小测" : last ? "再测一次" : "开始小测"}
      </Button>
      {error && <p className="mt-2 text-sm text-bad">{error}</p>}
    </section>
  );
}

const FRAME: Record<BlockType, string> = {
  text: "",
  key_point: "rounded-xl bg-accent-soft p-5",
  example: "rounded-xl border border-line bg-surface p-5",
  pitfall: "rounded-xl bg-warn-soft p-5",
  diagram: "rounded-xl border border-line bg-surface p-5",
  code: "",
};

function BlockView({ lessonId, block }: { lessonId: string; block: ViewBlock }) {
  const router = useRouter();
  const [jobId, setJobId] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  return (
    <section data-block={block.type} className={cn(FRAME[block.type])}>
      {(block.type !== "text" || block.title) && (
        <h2 className="mb-3 flex items-center gap-2 font-semibold">
          {block.type !== "text" && (
            <Badge tone={block.type === "pitfall" ? "warn" : "accent"}>
              {BLOCK_TYPES[block.type]}
            </Badge>
          )}
          {block.title}
        </h2>
      )}
      {block.type === "diagram" ? (
        <MermaidDiagram code={block.content} />
      ) : (
        <MathMarkdown>{block.content}</MathMarkdown>
      )}
      {block.steps.length > 0 && <Steps steps={block.steps} />}
      <Refs refs={block.refs} />
      {jobId ? (
        <div className="mt-4">
          <JobProgress
            jobId={jobId}
            label="重写这一段"
            onDone={() => {
              setJobId(null);
              router.refresh();
            }}
          />
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-1 text-xs">
          <TutorButton
            className="min-h-0! gap-1! rounded-md! px-2! py-1.5! text-xs! font-normal! text-muted hover:text-fg"
            target={{
              context: { lessonId },
              focus: { blockId: block.id, label: block.title || block.content.slice(0, 30) },
            }}
          >
            问老师
          </TutorButton>
          {Object.entries(REWRITE_MODES).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              disabled={busy}
              className="rounded-md px-2 py-1.5 text-muted hover:bg-sunken hover:text-fg"
              onClick={async () => {
                const r = await run(
                  () =>
                    call<{ jobId: string }>(`/api/lessons/${lessonId}/rewrite`, "POST", {
                      blockId: block.id,
                      mode,
                    }),
                  { refresh: false },
                );
                if (r) setJobId(r.jobId);
              }}
            >
              {label}
            </button>
          ))}
          {block.canRestore && (
            <button
              type="button"
              disabled={busy}
              className="rounded-md px-2 py-1.5 text-accent hover:bg-sunken"
              onClick={() =>
                run(() => call(`/api/lessons/${lessonId}/restore`, "POST", { blockId: block.id }))
              }
            >
              恢复上一版
            </button>
          )}
          {error && <span className="py-1.5 text-bad">{error}</span>}
        </div>
      )}
    </section>
  );
}

/** 解题步骤逐步展开，先让学生自己想。 */
export function Steps({ steps }: { steps: string[] }) {
  const [shown, setShown] = useState(0);
  return (
    <div className="mt-4 border-t border-line pt-4">
      <ol className="flex flex-col gap-3">
        {steps.slice(0, shown).map((s, i) => (
          <li key={i} className="grid grid-cols-[auto_1fr] gap-3">
            <span className="text-sm leading-7 text-muted tabular-nums">{i + 1}</span>
            <MathMarkdown>{s}</MathMarkdown>
          </li>
        ))}
      </ol>
      {shown < steps.length && (
        <div className="mt-3 flex gap-2">
          <Button variant="secondary" onClick={() => setShown(shown + 1)}>
            {shown ? `下一步（${shown} / ${steps.length}）` : "先自己想想，再看第一步"}
          </Button>
          {shown > 0 && (
            <Button variant="ghost" onClick={() => setShown(steps.length)}>
              全部展开
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
