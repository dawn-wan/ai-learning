import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Card, PageHeader } from "@/components/ui";
import { AskForm } from "@/features/asks/ask-form";
import { getAsk, listAsks, MAX_ASK } from "@/features/asks/service";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";
import { ocrReady } from "@/ocr/models";

export const metadata: Metadata = { title: "解题" };

export default async function AsksPage({ searchParams }: PageProps<"/asks">) {
  const userId = await getCurrentUserId();
  // from：改一改之前的题目，重新解答
  const { from } = await searchParams;
  const old = typeof from === "string" ? await orNotFound(getAsk(userId, from)) : null;
  const list = await listAsks(userId);
  return (
    <>
      <PageHeader title="解题" description="输入或拍一道题，AI 分步讲解，不懂的地方可以接着问" />
      <AskForm key={old?.id} initial={old?.text ?? ""} photo={ocrReady()} maxLength={MAX_ASK} />
      {list.length > 0 && (
        <Card className="mt-6">
          <h2 className="mb-2 font-semibold">问过的题</h2>
          <ul className="divide-y divide-line text-sm">
            {list.map((a) => (
              <li key={a.id}>
                <Link
                  href={`/asks/${a.id}`}
                  className="flex items-center gap-3 py-3 hover:text-accent"
                >
                  <span className="min-w-0 flex-1 truncate">{a.text}</span>
                  {!a.explanation ? (
                    <Badge>没有解答完</Badge>
                  ) : (
                    a.explanation.points[0] && <Badge>{a.explanation.points[0]}</Badge>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
