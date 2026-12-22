import type { Metadata } from "next";
import Link from "next/link";
import { Badge, ButtonLink, Card, cn, EmptyState, PageHeader, type Tone } from "@/components/ui";
import { getGoal } from "@/features/goals/service";
import { findActiveJob } from "@/features/jobs/service";
import { GenerateForm } from "@/features/questions/generate-form";
import { Solution, Stem } from "@/features/questions/question-body";
import { listQuestions, questionJobKey, questionStats } from "@/features/questions/service";
import { QUESTION_TYPES, VARIANT_LEVELS, type VerifyStatus } from "@/features/questions/types";
import { loadSyllabus } from "@/features/syllabus/service";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export const metadata: Metadata = { title: "题库" };

const STATUS: Record<VerifyStatus, { label: string; tone: Tone }> = {
  verified: { label: "已校验", tone: "good" },
  doubtful: { label: "待核对", tone: "warn" },
  voided: { label: "已作废", tone: "bad" },
};

export default async function QuestionsPage({
  params,
  searchParams,
}: PageProps<"/goals/[id]/questions">) {
  const { id } = await params;
  const { kp, sample } = await searchParams;
  const userId = await getCurrentUserId();
  const goal = await orNotFound(getGoal(userId, id));
  const [{ modules, points }, stats, list, jobId] = await Promise.all([
    loadSyllabus(goal.syllabusId),
    questionStats(goal.syllabusId),
    listQuestions(goal.syllabusId, {
      kpId: typeof kp === "string" && /^[\da-f-]{36}$/.test(kp) ? kp : undefined,
      sample: sample ? 30 : undefined,
    }),
    findActiveJob(userId, questionJobKey(id)),
  ]);
  const base = `/goals/${id}/questions`;
  const kpName = points.find((p) => p.id === kp)?.name;
  const numbers = [
    ["生成", stats.generated],
    ["格式不合格", stats.rejectedFormat],
    ["重复", stats.rejectedDuplicate],
    ["答案对不上", stats.rejectedAnswer],
    ["已校验", stats.verified],
    ["待核对", stats.doubtful],
    ["已作废", stats.voided],
  ] as const;
  return (
    <>
      <PageHeader
        title="题库"
        description={goal.title}
        actions={
          <ButtonLink variant="secondary" href={`/goals/${id}`}>
            返回目标
          </ButtonLink>
        }
      />
      <div className="flex flex-col gap-4">
        <GenerateForm
          key={jobId}
          goalId={id}
          activeJobId={jobId}
          modules={modules.map((m) => ({
            name: m.name,
            points: m.points.map((p) => ({ id: p.id, name: p.name })),
          }))}
        />
        <Card>
          <dl className="flex flex-wrap gap-x-8 gap-y-3">
            {numbers.map(([label, n]) => (
              <div key={label}>
                <dt className="text-xs text-muted">{label}</dt>
                <dd className="text-lg font-semibold tabular-nums">{n}</dd>
              </div>
            ))}
          </dl>
          {stats.recentRejects.length > 0 && (
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-muted">最近被淘汰的题</summary>
              <ul className="mt-2 flex flex-col gap-2">
                {stats.recentRejects.map((r, i) => (
                  <li key={i} className="rounded-lg bg-bg p-3">
                    <p className="text-bad">{r.reason}</p>
                    <p className="mt-1 break-words text-muted">{r.stem}</p>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Card>
        <nav aria-label="筛选题目" className="flex flex-wrap gap-2 text-sm">
          {[
            { href: base, label: "全部", on: !kp && !sample },
            { href: `${base}?sample=1`, label: "随机抽查 30 道", on: !!sample },
            ...(kpName ? [{ href: `${base}?kp=${kp}`, label: kpName, on: true }] : []),
          ].map((t) => (
            <Link
              key={t.label}
              href={t.href}
              aria-current={t.on ? "true" : undefined}
              className={cn(
                "rounded-lg px-3 py-2",
                t.on ? "bg-accent-soft text-accent" : "bg-sunken text-muted hover:text-fg",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        {!list.length && (
          <EmptyState title="还没有题目">
            在上面选择知识点出题；做练习时题目不够，也会自动补充。
          </EmptyState>
        )}
        {list.map((q) => (
          <Card key={q.id}>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
              <Badge>{QUESTION_TYPES[q.type]}</Badge>
              <Badge tone={STATUS[q.verifyStatus].tone}>{STATUS[q.verifyStatus].label}</Badge>
              {q.variantLevel && <Badge tone="accent">{VARIANT_LEVELS[q.variantLevel]}</Badge>}
              <span className="text-muted">
                {q.kpName} · 难度 {q.difficulty} · AI 生成
              </span>
            </div>
            <Stem>{q.stem}</Stem>
            <details className="mt-3" open={!!sample}>
              <summary className="cursor-pointer text-sm text-muted">答案和解析</summary>
              <div className="mt-3">
                <Solution {...q} />
              </div>
            </details>
          </Card>
        ))}
      </div>
    </>
  );
}
