import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { EditGoal } from "@/features/goals/edit-goal";
import { getGoal } from "@/features/goals/service";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export const metadata: Metadata = { title: "修改目标" };

export default async function EditGoalPage({ params }: PageProps<"/goals/[id]/edit">) {
  const { id } = await params;
  const goal = await orNotFound(getGoal(await getCurrentUserId(), id));
  return (
    <>
      <PageHeader
        title="修改目标"
        description="已经生成的知识点和课程不会改变；之后新生成的内容按新目标来。"
      />
      <EditGoal id={id} spec={{ ...goal.spec, deadline: goal.spec.deadline ?? null }} />
    </>
  );
}
