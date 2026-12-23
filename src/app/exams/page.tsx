import type { Metadata } from "next";
import Link from "next/link";
import { Badge, ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui";
import { TimeChart } from "@/features/analysis/time-chart";
import { blueprintFacts, blueprintJobKey, listBlueprints } from "@/features/exams/blueprints";
import { GoalPicker, NewBlueprint, StartExam } from "@/features/exams/exam-controls";
import { missingCount } from "@/features/exams/paper";
import { predictFrom } from "@/features/exams/report";
import { loadTargetGap } from "@/features/exams/target";
import { TargetGapNotice } from "@/features/exams/target-gap";
import { listExams } from "@/features/exams/service";
import { getGoal, listGoals } from "@/features/goals/service";
import { findActiveJob } from "@/features/jobs/service";
import { getCurrentUserId } from "@/lib/current-user";

export const metadata: Metadata = { title: "模考" };

const day = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;

export default async function ExamsPage({ searchParams }: PageProps<"/exams">) {
  const userId = await getCurrentUserId();
  const query = await searchParams;
  const goals = (await listGoals(userId)).filter((g) => g.status !== "building");
  const picked =
    goals.find((g) => g.id === query.goal) ?? goals.find((g) => g.status === "active") ?? goals[0];
  if (!picked) {
    return (
      <>
        <PageHeader title="模拟考试" />
        <EmptyState
          title="还没有可以考试的目标"
          action={<ButtonLink href="/goals/new">新建目标</ButtonLink>}
        >
          课程生成之后，就可以按真实试卷的结构组卷，限时模考。
        </EmptyState>
      </>
    );
  }
  const goal = await getGoal(userId, picked.id);
  const [blueprints, exams, jobId] = await Promise.all([
    listBlueprints(goal.id),
    listExams(userId, goal.id),
    findActiveJob(userId, blueprintJobKey(goal.id)),
  ]);
  const missing = await Promise.all(
    blueprints.map((b) => (b.confirmed ? missingCount(userId, b) : null)),
  );
  const open = exams.find((e) => e.status !== "submitted");
  const p = predictFrom(exams, goal.spec.totalScore);
  const gap = await loadTargetGap(userId, goal, exams);
  const scored = exams.filter((e) => e.result?.complete && e.result.max > 0).reverse();
  return (
    <>
      <PageHeader title="模拟考试" description={goal.title} />
      <GoalPicker goals={goals.map((g) => ({ id: g.id, title: g.title }))} goalId={goal.id} />
      <div className="flex flex-col gap-4">
        {open && (
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <p>
              <Badge tone="accent">
                {
                  { preparing: "正在准备", ready: "可以开始", running: "正在考试" }[
                    open.status as "ready"
                  ]
                }
              </Badge>
              <span className="ml-2 font-medium">{open.title}</span>
            </p>
            <ButtonLink href={`/exams/${open.id}`}>
              {open.status === "running" ? "继续作答" : "打开"}
            </ButtonLink>
          </Card>
        )}

        {p && (exams.length > 0 || p.range) && (
          <Card data-testid="prediction">
            <h2 className="font-semibold">预测分</h2>
            {p.range ? (
              <>
                <p className="mt-2 text-3xl font-semibold tabular-nums">
                  {p.range.low}～{p.range.high}
                  <span className="ml-2 text-base font-normal text-muted">/ {p.fullScore}</span>
                </p>
                <p className="mt-2 text-sm leading-6 text-muted">
                  估算，仅供参考。根据最近 {p.range.count} 次模考的得分率推算，越近的影响越大。 AI
                  出的题和真卷难度不完全一样。
                </p>
                {gap && (
                  <div className="mt-3">
                    <TargetGapNotice goalId={goal.id} gap={gap} />
                  </div>
                )}
              </>
            ) : (
              <p className="mt-2 text-sm leading-6 text-muted">
                再完成 {p.needed} 次模考后显示。只计入满分不低于 {p.minMax} 分、已经批改完的模考。
              </p>
            )}
          </Card>
        )}

        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">考试蓝图</h2>
              <p className="mt-1 text-sm text-muted">
                规定一张卷子有哪些题型、多少题、各多少分。核对确认后才能用来组卷
              </p>
            </div>
          </div>
          {blueprints.length > 0 && (
            <ul className="mb-4 divide-y divide-line">
              {blueprints.map((b, i) => {
                const f = blueprintFacts(b);
                return (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                    <div className="min-w-0 flex-1 basis-60">
                      <p className="font-medium">
                        {b.name}
                        {!b.confirmed && (
                          <span className="ml-2">
                            <Badge tone="warn">还没有核对</Badge>
                          </span>
                        )}
                      </p>
                      <p className="mt-1 text-sm text-muted">
                        {f.count} 题 · {f.total} 分 · {f.durationMin} 分钟
                        {missing[i] !== null &&
                          (missing[i]
                            ? ` · 题库里合适的题不够，要新出约 ${missing[i]} 题`
                            : " · 题库里的题够用")}
                      </p>
                    </div>
                    <ButtonLink variant="secondary" href={`/exams/blueprints/${b.id}`}>
                      {b.confirmed ? "修改" : "去核对"}
                    </ButtonLink>
                    {b.confirmed && !open && <StartExam blueprintId={b.id} missing={missing[i]!} />}
                  </li>
                );
              })}
            </ul>
          )}
          <NewBlueprint
            key={jobId}
            goalId={goal.id}
            initialJobId={jobId}
            first={!blueprints.length}
          />
        </Card>

        {scored.length > 1 && (
          <Card>
            <TimeChart
              title="历次模考得分率"
              kind="line"
              unit="%"
              max={100}
              points={scored.map((e) => ({
                label: day(e.submittedAt!),
                value: Math.round((e.result!.score / e.result!.max) * 100),
                note: `${e.result!.score} / ${e.result!.max} 分`,
              }))}
            />
          </Card>
        )}

        {exams.some((e) => e.status === "submitted") && (
          <Card>
            <h2 className="mb-2 font-semibold">模考记录</h2>
            <ul className="divide-y divide-line text-sm">
              {exams
                .filter((e) => e.status === "submitted")
                .map((e) => (
                  <li key={e.id}>
                    <Link
                      href={`/exams/${e.id}/report`}
                      className="flex flex-wrap items-center gap-3 py-3 hover:text-accent"
                    >
                      <span className="text-muted tabular-nums">{day(e.submittedAt!)}</span>
                      <span className="min-w-0 flex-1">{e.title}</span>
                      <span className="tabular-nums">
                        {!e.result
                          ? "没有作答，不计成绩"
                          : e.result.complete
                            ? `${e.result.score} / ${e.result.max} 分`
                            : "等待批改"}
                      </span>
                    </Link>
                  </li>
                ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
