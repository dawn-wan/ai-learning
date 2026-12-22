import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, Notice, PageHeader } from "@/components/ui";
import { BlueprintForm } from "@/features/exams/blueprint-form";
import { getBlueprint } from "@/features/exams/blueprints";
import { getGoal } from "@/features/goals/service";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export const metadata: Metadata = { title: "考试蓝图" };

export default async function BlueprintPage({ params }: PageProps<"/exams/blueprints/[id]">) {
  const { id } = await params;
  const userId = await getCurrentUserId();
  const b = await orNotFound(getBlueprint(userId, id));
  const goal = await getGoal(userId, b.goalId);
  return (
    <>
      <PageHeader
        title="考试蓝图"
        description={goal.title}
        actions={
          <ButtonLink variant="secondary" href={`/exams?goal=${goal.id}`}>
            返回模考
          </ButtonLink>
        }
      />
      <div className="mb-4 flex flex-col gap-3">
        {!b.confirmed && (
          <Notice tone="warn">
            请对照考试的官方说明，核对题型、题数、分值和时长。结构不对，模考成绩就没有参考意义。
          </Notice>
        )}
        {b.note && (
          <Notice>
            <span className="font-medium">AI 起草说明：</span>
            <span className="whitespace-pre-line">{b.note}</span>
          </Notice>
        )}
        <p className="text-sm text-muted">
          各模块考多少分，按知识点图谱里的占比分配，可以到
          <Link href={`/goals/${goal.id}/syllabus`} className="mx-1 underline">
            图谱
          </Link>
          里调整。
        </p>
      </div>
      <BlueprintForm
        id={b.id}
        goalId={goal.id}
        initial={{
          name: b.name,
          durationMin: b.durationMin,
          confirmed: b.confirmed,
          sections: b.sections,
        }}
        fullScore={goal.spec.totalScore}
      />
    </>
  );
}
