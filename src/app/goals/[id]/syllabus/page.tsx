import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { JobRefresh } from "@/components/job-refresh";
import { ButtonLink, PageHeader } from "@/components/ui";
import { activeSyllabusJob, getGoal } from "@/features/goals/service";
import { loadSyllabus } from "@/features/syllabus/service";
import { SyllabusEditor } from "@/features/syllabus/syllabus-editor";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export const metadata: Metadata = { title: "知识点图谱" };

export default async function SyllabusPage({ params }: PageProps<"/goals/[id]/syllabus">) {
  const { id } = await params;
  const userId = await getCurrentUserId();
  const goal = await orNotFound(getGoal(userId, id));
  if (goal.status === "building") redirect(`/goals/${id}`);
  const [{ modules, points, edges }, jobId] = await Promise.all([
    loadSyllabus(goal.syllabusId),
    activeSyllabusJob(userId, id),
  ]);
  const names = new Map(points.map((p) => [p.id, p.name]));
  return (
    <>
      <PageHeader
        title="知识点图谱"
        description={`${goal.title} · ${modules.length} 个模块，${points.length} 个知识点`}
        actions={
          <ButtonLink variant="secondary" href={`/goals/${id}`}>
            返回目标
          </ButtonLink>
        }
      />
      {jobId ? (
        <JobRefresh jobId={jobId} label="导入大纲" />
      ) : (
        <SyllabusEditor
          goalId={id}
          syllabusId={goal.syllabusId}
          modules={modules.map((m) => ({
            ...pick(m),
            points: m.points.map((p) => ({
              ...pick(p),
              prerequisites: edges.filter((e) => e.to === p.id).map((e) => names.get(e.from)!),
            })),
          }))}
        />
      )}
    </>
  );
}

type Node = Awaited<ReturnType<typeof loadSyllabus>>["points"][number];

/** 只把页面需要的字段传给浏览器。 */
const pick = (n: Node) => ({
  id: n.id,
  name: n.name,
  description: n.description,
  requirement: n.requirement,
  importance: n.importance,
  estMinutes: n.estMinutes,
  weight: n.weight,
  source: n.source,
  sourceQuote: n.sourceQuote,
});
