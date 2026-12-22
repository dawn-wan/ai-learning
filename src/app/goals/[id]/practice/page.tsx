import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge, ButtonLink, Card, PageHeader } from "@/components/ui";
import { getGoal } from "@/features/goals/service";
import { PracticeForm } from "@/features/practice/practice-form";
import { listSessions } from "@/features/practice/service";
import { SESSION_MODES } from "@/features/practice/types";
import { loadSyllabus } from "@/features/syllabus/service";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export const metadata: Metadata = { title: "专项练习" };

export default async function GoalPracticePage({
  params,
  searchParams,
}: PageProps<"/goals/[id]/practice">) {
  const { id } = await params;
  const { kp } = await searchParams;
  const goal = await orNotFound(getGoal(await getCurrentUserId(), id));
  if (goal.status === "building") redirect(`/goals/${id}`);
  const [{ modules }, sessions] = await Promise.all([
    loadSyllabus(goal.syllabusId),
    listSessions(id),
  ]);
  return (
    <>
      <PageHeader
        title="专项练习"
        description={goal.title}
        actions={
          <ButtonLink variant="secondary" href={`/goals/${id}`}>
            返回目标
          </ButtonLink>
        }
      />
      <PracticeForm
        goalId={id}
        initial={[kp ?? []].flat()}
        modules={modules.map((m) => ({
          id: m.id,
          name: m.name,
          points: m.points.map((p) => ({ id: p.id, name: p.name })),
        }))}
      />
      {sessions.length > 0 && (
        <Card className="mt-6">
          <h2 className="mb-2 font-semibold">最近的练习</h2>
          <ul className="divide-y divide-line text-sm">
            {sessions.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/practice/${s.id}`}
                  className="flex flex-wrap items-center gap-3 py-3 hover:text-accent"
                >
                  <Badge>{SESSION_MODES[s.mode]}</Badge>
                  <span className="min-w-0 flex-1">{s.title}</span>
                  <span className="text-muted tabular-nums">
                    {s.status === "submitted"
                      ? `${s.score} / ${s.total} 分`
                      : `已做 ${s.answered} / ${s.count} 题，继续`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
