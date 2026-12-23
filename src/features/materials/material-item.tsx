"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { JobProgress } from "@/components/job-progress";
import { Badge, Button, Card, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";
import type { listMaterials } from "./service";
import { MATERIAL_KINDS } from "./types";

type Item = Awaited<ReturnType<typeof listMaterials>>[number];

export function MaterialItem({ item: m }: { item: Item }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <Badge>{MATERIAL_KINDS[m.kind]}</Badge>
        <div className="min-w-0 flex-1">
          {m.status === "ready" ? (
            <Link href={`/materials/${m.id}`} className="font-medium break-words hover:text-accent">
              {m.name}
            </Link>
          ) : (
            <span className="font-medium break-words">{m.name}</span>
          )}
          {m.status === "ready" && (
            <p className="text-sm text-muted">
              {m.pages ? `${m.pages} 页 · ` : ""}
              {m.characters.toLocaleString()} 字
            </p>
          )}
        </div>
        {m.status === "failed" && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => run(() => call(`/api/materials/${m.id}/retry`, "POST"))}
          >
            重试
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            if (window.confirm(`删除「${m.name}」？已经生成的课程和题目会保留。`)) {
              void run(() => call(`/api/materials/${m.id}`, "DELETE"));
            }
          }}
        >
          删除
        </Button>
      </div>
      {m.status === "processing" && m.jobId && (
        <div className="mt-3">
          <JobProgress jobId={m.jobId} label="解析资料" onDone={() => router.refresh()} />
        </div>
      )}
      {m.status === "failed" && (
        <div className="mt-3">
          <Notice tone="bad">{m.error}</Notice>
        </div>
      )}
      {m.note && <p className="mt-3 text-sm text-warn">{m.note}</p>}
      {error && <p className="mt-3 text-sm text-bad">{error}</p>}
    </Card>
  );
}
