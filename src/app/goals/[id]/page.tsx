import Link from "next/link";
import { JobRefresh } from "@/components/job-refresh";
import { Badge, ButtonLink, Card, Notice, PageHeader, Progress } from "@/components/ui";
import { GoalActions } from "@/features/goals/goal-actions";
import { getGoal, latestSyllabusJob } from "@/features/goals/service";
import { GOAL_TYPES } from "@/features/goals/spec";
import { listLessons } from "@/features/lessons/service";
import { lessonAdvice, loadPlacementOutcome } from "@/features/placement/outcome";
import { PlacementPrompt } from "@/features/placement/placement-prompt";
import { latestPlacement } from "@/features/placement/service";
import { MasteryMap } from "@/features/progress/mastery-map";
import { loadMastery } from "@/features/progress/queries";
import { countUnverified, loadSyllabus } from "@/features/syllabus/service";
import { orNotFound } from "@/lib/page";
import { getCurrentUserId } from "@/lib/current-user";

export default async function GoalPage({ params }: PageProps<"/goals/[id]">) {
  const { id } = await params;
  const userId = await getCurrentUserId();
  const goal = await orNotFound(getGoal(userId, id));
  const header = (
    <PageHeader
      title={goal.title}
      description={[
        GOAL_TYPES[goal.type],
        goal.spec.examVariant,
        goal.examDate && `考试日期 ${goal.examDate}`,
        goal.spec.deadline && !goal.examDate && `希望 ${goal.spec.deadline} 前完成`,
        goal.targetScore && `目标 ${goal.targetScore} / ${goal.spec.totalScore} 分`,
        `每天 ${goal.dailyMinutes} 分钟`,
      ]
        .filter(Boolean)
        .join(" · ")}
      actions={<GoalActions id={id} title={goal.title} status={goal.status} />}
    />
  );
  if (goal.status === "building") {
    const jobId = await latestSyllabusJob(userId, id);
    return (
      <>
        {header}
        {jobId ? (
          <JobRefresh jobId={jobId} label="生成知识点图谱" />
        ) : (
          <Notice tone="bad">没有找到生成任务，请删除这个目标后重新创建。</Notice>
        )}
      </>
    );
  }
  const [{ modules, edges }, list, unverified, mastery, placement] = await Promise.all([
    loadSyllabus(goal.syllabusId),
    listLessons(id),
    countUnverified(goal.syllabusId),
    loadMastery(id),
    latestPlacement(id),
  ]);
  const outcome = await loadPlacementOutcome(id, edges, mastery);
  const lessons = list.map((l) => ({ ...l, advice: lessonAdvice(l, outcome) }));
  const done = lessons.filter((l) => l.completedAt).length;
  const skipped = lessons.filter((l) => l.advice === "skip").length;
  const next = lessons.find((l) => !l.completedAt && l.advice !== "skip");
  return (
    <>
      {header}
      <div className="flex flex-col gap-4">
        {goal.spec.limits && (
          <Notice tone="warn">这个主题比较敏感，内容会限定范围：{goal.spec.limits}</Notice>
        )}
        {goal.type === "exam" && unverified > 0 && (
          <Notice tone="warn">
            有 {unverified} 个知识点由 AI 生成、还没有核对，可能和当年考纲不一致。建议
            <Link href={`/goals/${id}/syllabus`} className="mx-1 underline">
              导入官方考试说明
            </Link>
            或逐项核对。
          </Notice>
        )}
        {placement?.status !== "submitted" && <PlacementPrompt goalId={id} started={!!placement} />}
        <Card>
          <div className="flex flex-wrap items-center gap-4">
            <div className="min-w-48 flex-1">
              <p className="mb-2 text-sm text-muted">
                课程进度 {done} / {lessons.length}
                {skipped > 0 && `，另有 ${skipped} 课已经会，可以跳过`}
              </p>
              <Progress
                value={lessons.length ? (done + skipped) / lessons.length : 0}
                label="课程进度"
              />
            </div>
            {next && (
              <ButtonLink href={`/lessons/${next.id}`}>{done ? "继续学习" : "开始学习"}</ButtonLink>
            )}
            <ButtonLink variant="secondary" href={`/goals/${id}/syllabus`}>
              知识点图谱
            </ButtonLink>
            <ButtonLink variant="secondary" href={`/goals/${id}/practice`}>
              专项练习
            </ButtonLink>
            <ButtonLink variant="secondary" href={`/goals/${id}/questions`}>
              题库
            </ButtonLink>
            <ButtonLink variant="secondary" href={`/goals/${id}/materials`}>
              资料
            </ButtonLink>
          </div>
        </Card>
        <MasteryMap goalId={id} modules={modules} mastery={mastery} />
        {modules.map((m) => {
          const own = lessons.filter((l) => l.moduleId === m.id);
          if (!own.length) return null;
          return (
            <Card key={m.id}>
              <h2 className="mb-2 font-semibold">
                {m.name}
                <span className="ml-2 text-sm font-normal text-muted">
                  占 {m.weight.toFixed(0)}%
                </span>
              </h2>
              <ul className="divide-y divide-line">
                {own.map((l) => (
                  <li key={l.id}>
                    <Link
                      href={`/lessons/${l.id}`}
                      className="flex items-center gap-3 py-3 text-sm hover:text-accent"
                    >
                      <span className="min-w-0 flex-1">{l.title}</span>
                      <span className="text-muted">{l.estMinutes} 分钟</span>
                      {l.completedAt ? (
                        <Badge tone="good">已学完</Badge>
                      ) : l.advice === "skip" ? (
                        <Badge tone="accent">已经会，可跳过</Badge>
                      ) : l.advice === "focus" ? (
                        <Badge tone="warn">重点学</Badge>
                      ) : (
                        <Badge>未学</Badge>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </div>
    </>
  );
}
