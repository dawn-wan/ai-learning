import type { Metadata } from "next";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { getGoal } from "@/features/goals/service";
import { AddMaterial } from "@/features/materials/add-material";
import { MaterialItem } from "@/features/materials/material-item";
import { listMaterials } from "@/features/materials/service";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export const metadata: Metadata = { title: "资料" };

export default async function MaterialsPage({ params }: PageProps<"/goals/[id]/materials">) {
  const { id } = await params;
  const userId = await getCurrentUserId();
  const goal = await orNotFound(getGoal(userId, id));
  const list = await listMaterials(userId, id);
  return (
    <>
      <PageHeader
        title="资料"
        description="导入教材或讲义后，新生成的课程、题目和答疑会参考其中相关的内容，并标注出处。已经生成的课程不会改变。"
        actions={
          <ButtonLink variant="secondary" href={`/goals/${id}`}>
            返回目标
          </ButtonLink>
        }
      />
      <p className="mb-4 text-sm text-muted">目标：{goal.title}</p>
      <div className="flex flex-col gap-4">
        <AddMaterial goalId={id} />
        {!list.length && <EmptyState title="还没有资料">不导入资料也可以正常学习。</EmptyState>}
        {list.map((m) => (
          <MaterialItem key={`${m.id}-${m.status}`} item={m} />
        ))}
      </div>
    </>
  );
}
