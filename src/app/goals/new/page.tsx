import type { Metadata } from "next";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { GoalWizard } from "@/features/goals/goal-wizard";
import { getGoalQuota, goalQuotaError } from "@/features/goals/quota";
import { getLlmState } from "@/features/llm-settings/service";
import { requireUser } from "@/lib/current-user";

export const metadata: Metadata = { title: "新建目标" };

export default async function NewGoalPage() {
  const user = await requireUser();
  const [state, quota] = await Promise.all([getLlmState(user.id), getGoalQuota(user.id)]);
  const quotaError = goalQuotaError(quota, true);
  return (
    <>
      <PageHeader title="新建目标" description={`今日还可操作目标 ${quota.remaining} 次`} />
      {quotaError ? (
        <EmptyState
          title="暂时无法新建目标"
          action={<ButtonLink href="/goals">返回学习目标</ButtonLink>}
        >
          {quotaError.message}
        </EmptyState>
      ) : state === "none" && user.role !== "admin" ? (
        <EmptyState title="还没有可用的模型">请联系管理员配置模型后再来新建目标。</EmptyState>
      ) : state === "none" ? (
        <EmptyState
          title="先配置一个大模型"
          action={<ButtonLink href="/settings/models">去配置</ButtonLink>}
        >
          课程、题目和批改都由你配置的模型生成。暂时没有 Key，也可以先用演示模型熟悉流程。
        </EmptyState>
      ) : (
        <GoalWizard />
      )}
    </>
  );
}
