import Link from "next/link";
import { Badge, Notice, PageHeader } from "@/components/ui";
import { getGoal } from "@/features/goals/service";
import { LessonView } from "@/features/lessons/lesson-view";
import { getLesson, listLessons } from "@/features/lessons/service";
import { lessonAdvice, loadPlacementOutcome } from "@/features/placement/outcome";
import { listQuizzes } from "@/features/practice/service";
import { loadMastery } from "@/features/progress/queries";
import { loadSyllabus } from "@/features/syllabus/service";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export default async function LessonPage({ params }: PageProps<"/lessons/[id]">) {
  const { id } = await params;
  const userId = await getCurrentUserId();
  const lesson = await orNotFound(getLesson(userId, id));
  const [goal, all] = await Promise.all([
    getGoal(userId, lesson.goalId),
    listLessons(lesson.goalId),
  ]);
  const quizzes = await listQuizzes(id);
  const index = all.findIndex((l) => l.id === id);
  const [{ edges }, mastery] = await Promise.all([
    loadSyllabus(goal.syllabusId),
    loadMastery(goal.id),
  ]);
  const outcome = await loadPlacementOutcome(goal.id, edges, mastery);
  const next = all.slice(index + 1).find((l) => lessonAdvice(l, outcome) !== "skip");
  const known = lessonAdvice(all[index], outcome) === "skip";
  return (
    <>
      <p className="mb-2 text-sm text-muted">
        <Link href={`/goals/${goal.id}`} className="hover:text-accent">
          {goal.title}
        </Link>{" "}
        · 第 {index + 1} / {all.length} 课
      </p>
      <PageHeader
        title={lesson.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            约 {lesson.estMinutes} 分钟
            {lesson.kps.map((k) => (
              <Badge key={k.id}>{k.name}</Badge>
            ))}
          </span>
        }
      />
      {known && (
        <div className="mb-4">
          <Notice>摸底说明这一课的内容你已经会了，可以跳过，也可以当作复习看一遍。</Notice>
        </div>
      )}
      <LessonView
        key={`${lesson.id}-${lesson.status}`}
        id={lesson.id}
        ready={lesson.status === "ready"}
        completed={!!lesson.completedAt}
        nextId={next?.id ?? null}
        blocks={lesson.blocks.map((b) => ({
          id: b.id,
          type: b.type,
          title: b.title,
          content: b.content,
          steps: b.steps,
          refs: b.refs,
          canRestore: b.history.length > 0,
        }))}
        quizzes={quizzes}
      />
    </>
  );
}
