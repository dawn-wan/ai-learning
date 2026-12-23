import Link from "next/link";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui";
import { loadTargetGap, type TargetGap } from "@/features/exams/target";
import { listGoals } from "@/features/goals/service";
import { GoalPlan } from "@/features/plan/goal-plan";
import { getTodayPlan, studyStreak, type TodayPlan } from "@/features/plan/service";
import { getCurrentUserId } from "@/lib/current-user";

export default async function Home() {
  const userId = await getCurrentUserId();
  const goals = await listGoals(userId);
  const active = goals.filter((g) => g.status === "active");
  const building = goals.filter((g) => g.status === "building");
  // 逐个生成：每个目标都要占用一个事务连接
  const plans: { plan: TodayPlan; gap: TargetGap | null }[] = [];
  for (const g of active) {
    const plan = await getTodayPlan(userId, g.id);
    plans.push({ plan, gap: plan.over ? null : await loadTargetGap(userId, g) });
  }
  const days = await studyStreak(userId);
  return (
    <>
      <PageHeader title="今日任务" description={days ? `已经连续学习 ${days} 天` : undefined} />
      {!active.length && !building.length && (
        <EmptyState
          title="还没有学习目标"
          action={<ButtonLink href="/goals/new">新建目标</ButtonLink>}
        >
          告诉它你想学什么，会生成课程，并安排每天的学习任务。
        </EmptyState>
      )}
      <div className="flex flex-col gap-4">
        {plans.map(({ plan, gap }) => (
          <GoalPlan key={plan.goalId} plan={plan} gap={gap} />
        ))}
        {building.map((g) => (
          <Card key={g.id} className="text-sm">
            <Link href={`/goals/${g.id}`} className="underline">
              {g.title}
            </Link>
            <span className="ml-2 text-muted">正在生成课程，完成后会安排每天的任务。</span>
          </Card>
        ))}
      </div>
    </>
  );
}
