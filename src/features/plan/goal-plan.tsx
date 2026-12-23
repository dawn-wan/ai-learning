import Link from "next/link";
import { Badge, Card, cn, Notice, type Tone } from "@/components/ui";
import { daysBetween } from "@/lib/time";
import { PlacementPrompt } from "@/features/placement/placement-prompt";
import type { TargetGap } from "@/features/exams/target";
import { TargetGapNotice } from "@/features/exams/target-gap";
import type { TodayPlan } from "./service";
import { PlanButton, StartTask } from "./task-actions";
import { TASK_TYPES, type TaskType } from "./types";

const TONE: Record<TaskType, Tone> = {
  exam: "accent",
  stage: "accent",
  review: "warn",
  mistake: "bad",
  relearn: "bad",
  practice: "accent",
  lesson: "good",
};

const hours = (minutes: number) =>
  minutes < 90 ? `${minutes} 分钟` : `${Math.round(minutes / 60)} 小时`;

/** 一个目标今天的安排。 */
export function GoalPlan({ plan, gap }: { plan: TodayPlan; gap: TargetGap | null }) {
  const { tasks, feasibility: f } = plan;
  const next = tasks.find((t) => !t.done)?.id;
  const done = tasks.filter((t) => t.done);
  const minutes = tasks.reduce((s, t) => s + t.estMinutes, 0);
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">
          <Link href={`/goals/${plan.goalId}`} className="hover:text-accent">
            {plan.title}
          </Link>
        </h2>
        {plan.examDate && !plan.over && (
          <p className="text-sm">
            距离考试 <strong className="text-lg">{daysBetween(plan.date, plan.examDate)}</strong> 天
            <span className="ml-2 text-muted">{plan.phase}</span>
          </p>
        )}
      </div>
      {tasks.length > 0 && (
        <p className="mt-1 text-sm text-muted">
          完成 {done.length} / {tasks.length} 项，共约 {minutes} 分钟（每天 {plan.dailyMinutes}{" "}
          分钟）
        </p>
      )}
      {f && !f.ok && (
        <div className="mt-3">
          {f.enough ? (
            <Notice>
              考前学不完全部内容，会优先安排高分值的部分。按现在的时长大约能覆盖{" "}
              {Math.round(f.coverage)}% 的分值，学扎实的话够得到目标 {plan.targetScore} 分。
            </Notice>
          ) : (
            <Notice tone="warn">
              按现在的安排，{plan.examDate ? "考前" : `到 ${plan.deadline} `}
              学不完全部内容：还需要约 {hours(f.needed)}，只有 {hours(f.available)}。
              {f.dailyNeeded && `每天学 ${f.dailyNeeded} 分钟才能学完；`}
              保持现在的时长，优先学{plan.examDate ? "高分值" : "重要"}内容，大约能覆盖{" "}
              {Math.round(f.coverage)}%{plan.examDate && " 的分值，很可能到不了目标分"}。可以
              <Link href={`/goals/${plan.goalId}/edit`} className="mx-1 underline">
                调整每日时长{plan.examDate ? "或目标分" : "或完成日期"}
              </Link>
              。
            </Notice>
          )}
        </div>
      )}
      {gap && (
        <div className="mt-3">
          <TargetGapNotice goalId={plan.goalId} gap={gap} />
        </div>
      )}
      {plan.needBlueprint && (
        <div className="mt-3">
          <Notice>
            现在是{plan.phase}，建议定期模考。先
            <Link href={`/exams?goal=${plan.goalId}`} className="mx-1 underline">
              准备考试蓝图
            </Link>
            ，核对后会自动排进每日任务。
          </Notice>
        </div>
      )}
      {plan.suggestPlacement && (
        <div className="mt-3">
          <PlacementPrompt goalId={plan.goalId} />
        </div>
      )}
      {plan.over ? (
        <p className="mt-4 text-sm text-muted">考试日期已到，不再安排任务。可以归档这个目标。</p>
      ) : plan.rest ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          <span className="text-muted">今天不是学习日，好好休息。</span>
          <PlanButton goalId={plan.goalId}>今天也想学</PlanButton>
        </div>
      ) : !tasks.length ? (
        <p className="mt-4 text-sm text-muted">
          没有需要安排的内容：要学的课都学完了，也没有到期的复习。
        </p>
      ) : (
        <>
          <ol className="mt-4 divide-y divide-line">
            {tasks.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1 basis-60">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={TONE[t.type]}>{TASK_TYPES[t.type]}</Badge>
                    <span className={cn("font-medium", t.done && "text-muted line-through")}>
                      {t.title}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    约 {t.estMinutes} 分钟 · {t.reason}
                  </p>
                </div>
                {t.done ? (
                  <Badge tone="good">已完成</Badge>
                ) : (
                  <StartTask id={t.id} started={t.started} primary={t.id === next} />
                )}
              </li>
            ))}
          </ol>
          {next && (
            <div className="mt-3 flex justify-end">
              <PlanButton goalId={plan.goalId}>重新安排</PlanButton>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
