import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { practiceSessions, questions } from "@/db/schema";
import { withScore } from "@/features/practice/grading";
import { AppError, notFound } from "@/lib/errors";

/** 一张交过的卷子，按部分分组。交卷前不能导出，否则能提前看到题目和答案。 */
export async function loadPaper(userId: string, id: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(practiceSessions)
    .where(
      and(
        eq(practiceSessions.id, id),
        eq(practiceSessions.userId, userId),
        eq(practiceSessions.mode, "exam"),
      ),
    );
  if (!row) throw notFound("模考");
  if (row.status !== "submitted") throw new AppError("交卷后才能导出", 409);
  const ids = row.items.flatMap((i) => i.questionId ?? []);
  const list = ids.length
    ? await db.select().from(questions).where(inArray(questions.id, ids))
    : [];
  const items = row.items.flatMap((item) => {
    const q = list.find((x) => x.id === item.questionId);
    return q ? [{ section: item.section!, question: withScore(q, item.score!) }] : [];
  });
  return {
    title: row.title,
    durationMin: row.durationMin!,
    total: items.reduce((s, i) => s + i.question.maxScore, 0),
    sections: [...Map.groupBy(items, (i) => i.section).entries()].map(([name, group]) => ({
      name,
      questions: group.map((i) => ({ number: items.indexOf(i) + 1, ...i.question })),
    })),
  };
}
