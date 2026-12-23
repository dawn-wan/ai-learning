import type { Metadata } from "next";
import { Badge, ButtonLink, Notice, PageHeader } from "@/components/ui";
import { getMaterial } from "@/features/materials/service";
import { MATERIAL_KINDS } from "@/features/materials/types";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export const metadata: Metadata = { title: "资料内容" };

export default async function MaterialPage({ params }: PageProps<"/materials/[id]">) {
  const { id } = await params;
  const m = await orNotFound(getMaterial(await getCurrentUserId(), id));
  return (
    <>
      <PageHeader
        title={m.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge>{MATERIAL_KINDS[m.kind]}</Badge>
            提取出来的文字，排版和公式可能与原文不同
          </span>
        }
        actions={
          <ButtonLink variant="secondary" href={`/goals/${m.goalId}/materials`}>
            返回资料
          </ButtonLink>
        }
      />
      {m.note && <Notice tone="warn">{m.note}</Notice>}
      <div className="mt-4 flex flex-col gap-6">
        {m.content.map((p) => (
          <section
            key={p.page ?? 0}
            id={p.page ? `p${p.page}` : undefined}
            className="scroll-mt-4 rounded-xl border border-line bg-surface p-5 target:border-accent"
          >
            {p.page && <h2 className="mb-2 text-sm text-muted">第 {p.page} 页</h2>}
            <p className="text-sm leading-7 break-words whitespace-pre-wrap">{p.text}</p>
          </section>
        ))}
      </div>
    </>
  );
}
