import type { Metadata } from "next";
import { JobRefresh } from "@/components/job-refresh";
import { MathMarkdown } from "@/components/math-markdown";
import { ButtonLink, Card, Notice, PageHeader } from "@/components/ui";
import { DeleteAsk } from "@/features/asks/delete-ask";
import { ExplanationView } from "@/features/asks/explanation-view";
import { getAsk } from "@/features/asks/service";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export const metadata: Metadata = { title: "题目解答" };

export default async function AskPage({ params }: PageProps<"/asks/[id]">) {
  const { id } = await params;
  const ask = await orNotFound(getAsk(await getCurrentUserId(), id));
  return (
    <>
      <PageHeader
        title="题目解答"
        actions={
          <>
            <ButtonLink variant="secondary" href="/asks">
              再问一题
            </ButtonLink>
            <ButtonLink variant="secondary" href={`/asks?from=${id}`}>
              改题目
            </ButtonLink>
            <DeleteAsk id={id} />
          </>
        }
      />
      <Card className="mb-4">
        <MathMarkdown>{ask.text.replace(/\n/g, "  \n")}</MathMarkdown>
      </Card>
      {ask.explanation ? (
        <ExplanationView id={id} explanation={ask.explanation} check={ask.check} />
      ) : ask.jobId ? (
        <JobRefresh jobId={ask.jobId} label="解答题目" />
      ) : (
        <Notice tone="bad">没有找到解答任务，请点「改题目」重新提交。</Notice>
      )}
    </>
  );
}
