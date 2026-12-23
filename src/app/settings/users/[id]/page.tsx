import type { Metadata } from "next";
import { MathMarkdown } from "@/components/math-markdown";
import { Badge, ButtonLink, Card, EmptyState, PageHeader, type Tone } from "@/components/ui";
import { CAUSES } from "@/core/causes";
import { getUserActivity, getUserForAdmin } from "@/features/admin/service";
import { AnalysisFilters } from "@/features/analysis/analysis-controls";
import { CausePanel, StatTiles, TrendPanel, WeakPanel } from "@/features/analysis/panels";
import { loadStats, RANGES, rangeSchema } from "@/features/analysis/stats";
import { listGoals } from "@/features/goals/service";
import { MasteryMap } from "@/features/progress/mastery-map";
import { Stem } from "@/features/questions/question-body";
import { requireAdmin } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export const metadata: Metadata = { title: "用户学习情况" };

const STATE: Record<string, { label: string; tone: Tone }> = {
  right: { label: "做对", tone: "good" },
  wrong: { label: "做错", tone: "bad" },
  grading: { label: "批改中", tone: "neutral" },
  voided: { label: "题目已作废", tone: "neutral" },
};

/** 管理员查看某个用户的学习情况，只读。 */
export default async function UserPage({
  params,
  searchParams,
}: PageProps<"/settings/users/[id]">) {
  const admin = await requireAdmin();
  const { id } = await params;
  const user = await orNotFound(getUserForAdmin(admin.id, id));
  const query = await searchParams;
  const goals = (await listGoals(id)).filter((g) => g.status !== "building");
  const goal = goals.find((g) => g.id === query.goal) ?? goals[0];
  const header = (
    <PageHeader
      title={`${user.name}的学习情况`}
      description={goal && `${goal.title} · 课程进度 ${goal.lessonsDone} / ${goal.lessonsTotal}`}
      actions={
        <ButtonLink variant="secondary" href="/settings/users">
          返回用户列表
        </ButtonLink>
      }
    />
  );
  if (!goal) {
    return (
      <>
        {header}
        <EmptyState title="还没有学习目标">对方建好目标并开始学习后，这里会显示数据。</EmptyState>
      </>
    );
  }
  const days = rangeSchema.catch(30).parse(query.days);
  const [stats, activity] = await Promise.all([
    loadStats(id, goal.id, days),
    getUserActivity(admin.id, id, goal.id),
  ]);
  return (
    <>
      {header}
      <AnalysisFilters
        path={`/settings/users/${id}`}
        goals={goals.map((g) => ({ id: g.id, title: g.title }))}
        goalId={goal.id}
        days={days}
        ranges={Object.entries(RANGES)}
      />
      <div className="flex flex-col gap-4">
        <StatTiles stats={stats} />
        <TrendPanel stats={stats} />
        <CausePanel stats={stats} readOnly />
        <WeakPanel stats={stats} readOnly />
        <MasteryMap goalId={goal.id} modules={stats.modules} mastery={stats.mastery} readOnly />
        <Card>
          <h2 className="mb-2 font-semibold">还没攻克的错题</h2>
          {!activity.mistakes.length && <p className="text-sm text-muted">没有。</p>}
          <ul className="divide-y divide-line text-sm">
            {activity.mistakes.map((m) => (
              <li key={m.id} className="py-3">
                <p className="mb-1 flex flex-wrap items-center gap-2">
                  <Badge tone="bad">{m.cause ? CAUSES[m.cause] : "还没有分析"}</Badge>
                  <span className="text-muted">{m.point}</span>
                </p>
                <Stem>{m.stem}</Stem>
                {m.analysis && (
                  <MathMarkdown className="mt-1 text-muted">{m.analysis}</MathMarkdown>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <h2 className="mb-2 font-semibold">最近作答</h2>
          {!activity.answers.length && <p className="text-sm text-muted">还没有作答。</p>}
          <ul className="divide-y divide-line text-sm">
            {activity.answers.map((a) => (
              <li key={a.id} className="py-3">
                <p className="mb-1 flex flex-wrap items-center gap-2">
                  <Badge tone={STATE[a.state].tone}>{STATE[a.state].label}</Badge>
                  <span className="text-muted">
                    {a.at.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })} · {a.session}
                    {a.score !== null && ` · ${a.score} / ${a.maxScore} 分`}
                  </span>
                </p>
                <Stem>{a.stem}</Stem>
                <details className="mt-1">
                  <summary className="text-muted">查看作答和答案</summary>
                  <p className="mt-2 text-muted">作答</p>
                  <MathMarkdown>{a.answer || "（空）"}</MathMarkdown>
                  <p className="mt-2 text-muted">答案</p>
                  <MathMarkdown>{a.expected || "（没有固定答案）"}</MathMarkdown>
                </details>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
