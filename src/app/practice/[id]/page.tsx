import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PracticeView } from "@/features/practice/practice-view";
import { getSession } from "@/features/practice/service";
import { getCurrentUserId } from "@/lib/current-user";
import { orNotFound } from "@/lib/page";

export const metadata: Metadata = { title: "练习" };

export default async function PracticePage({ params }: PageProps<"/practice/[id]">) {
  const { id } = await params;
  const session = await orNotFound(getSession(await getCurrentUserId(), id));
  if (session.status === "submitted") redirect(`/practice/${id}/result`);
  return <PracticeView initial={session} />;
}
