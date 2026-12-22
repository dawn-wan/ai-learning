import type { Metadata } from "next";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { AnalysisFilters, SummaryCard } from "@/features/analysis/analysis-controls";
import { CausePanel, StatTiles, TrendPanel, WeakPanel } from "@/features/analysis/panels";
import { loadStats, RANGES, rangeSchema } from "@/features/analysis/stats";
import { latestSummary } from "@/features/analysis/summary";
import { listGoals } from "@/features/goals/service";
import { MasteryMap } from "@/features/progress/mastery-map";
import { getCurrentUserId } from "@/lib/current-user";

export const metadata: Metadata = { title: "学习分析" };

export default async function AnalysisPage({ searchParams }: PageProps<"/analysis">) {
  const userId = await getCurrentUserId();
  const query = await searchParams;
  const goals = (await listGoals(userId)).filter((g) => g.status !== "building");
  const goal =
    goals.find((g) => g.id === query.goal) ?? goals.find((g) => g.status === "active") ?? goals[0];
  if (!goal) {
    return (
      <>
        <PageHeader title="学习分析" />
        <EmptyState
          title="还没有可以分析的内容"
          action={<ButtonLink href="/goals/new">新建目标</ButtonLink>}
        >
          做过一些题之后，这里会显示薄弱点、错因和趋势。
        </EmptyState>
      </>
    );
  }
  const days = rangeSchema.catch(7).parse(query.days);
  const [stats, { summary, jobId }] = await Promise.all([
    loadStats(userId, goal.id, days),
    latestSummary(userId, goal.id, days),
  ]);
  return (
    <>
      <PageHeader title="学习分析" description={goal.title} />
      <AnalysisFilters
        goals={goals.map((g) => ({ id: g.id, title: g.title }))}
        goalId={goal.id}
        days={days}
        ranges={Object.entries(RANGES)}
      />
      <div className="flex flex-col gap-4">
        <StatTiles stats={stats} />
        <SummaryCard
          key={`${goal.id}-${days}-${jobId}`}
          goalId={goal.id}
          days={days}
          summary={summary}
          initialJobId={jobId}
          enabled={stats.current.answered > 0}
        />
        <TrendPanel stats={stats} />
        <CausePanel stats={stats} />
        <h2 className="mt-4 text-lg font-semibold">目前的掌握情况</h2>
        <WeakPanel stats={stats} />
        <MasteryMap goalId={goal.id} modules={stats.modules} mastery={stats.mastery} />
      </div>
    </>
  );
}
