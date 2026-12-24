import type { Metadata } from "next";
import Link from "next/link";
import { Badge, ButtonLink, Card, EmptyState, PageHeader, Progress } from "@/components/ui";
import { getGoalQuota } from "@/features/goals/quota";
import { listGoals } from "@/features/goals/service";
import { GOAL_TYPES } from "@/features/goals/spec";
import { getCurrentUserId } from "@/lib/current-user";

export const metadata: Metadata = { title: "目标" };

export default async function GoalsPage() {
  const userId = await getCurrentUserId();
  const [goals, quota] = await Promise.all([listGoals(userId), getGoalQuota(userId)]);
  return (
    <>
      <PageHeader
        title="学习目标"
        description={`已保留 ${quota.total} / ${quota.maxGoals} 个目标 · 今日还可操作 ${quota.remaining} / ${quota.dailyGoalOperations} 次`}
        actions={goals.length > 0 && <ButtonLink href="/goals/new">新建目标</ButtonLink>}
      />
      {!goals.length && (
        <EmptyState
          title="还没有学习目标"
          action={<ButtonLink href="/goals/new">新建目标</ButtonLink>}
        >
          说出你想学什么，系统会拆成知识点，安排课程和练习。
        </EmptyState>
      )}
      <ul className="flex flex-col gap-3">
        {goals.map((g) => (
          <li key={g.id}>
            <Link href={`/goals/${g.id}`} className="block">
              <Card className="hover:border-accent">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{g.title}</span>
                  <Badge>{GOAL_TYPES[g.type]}</Badge>
                  {g.status === "building" && <Badge tone="warn">生成中</Badge>}
                  {g.status === "archived" && <Badge>已归档</Badge>}
                  {g.examDate && (
                    <span className="ml-auto text-sm text-muted">考试日期 {g.examDate}</span>
                  )}
                </div>
                <div className="mt-3 flex items-center gap-3 text-sm text-muted">
                  <Progress
                    value={g.lessonsTotal ? g.lessonsDone / g.lessonsTotal : 0}
                    label="课程进度"
                  />
                  <span className="whitespace-nowrap tabular-nums">
                    {g.lessonsDone} / {g.lessonsTotal} 课
                  </span>
                </div>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
