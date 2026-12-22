import { eq, inArray } from "drizzle-orm";
import { groupLessons } from "@/core/lesson-plan";
import { topoOrder } from "@/core/graph";
import type { Tx } from "@/db";
import { goals, lessonKps, lessons } from "@/db/schema";
import { loadSyllabus } from "@/features/syllabus/service";

/**
 * 让课程目录和图谱保持一致：新知识点加进新课，知识点被删光的课一并删除，
 * 已经生成的课程保留内容，只更新顺序。
 */
export async function syncLessons(goalId: string, tx: Tx) {
  const [goal] = await tx.select().from(goals).where(eq(goals.id, goalId));
  const { points, edges } = await loadSyllabus(goal.syllabusId, tx);
  const byId = new Map(points.map((p) => [p.id, p]));
  const order = topoOrder(
    points.map((p) => p.id),
    edges,
  );
  const position = new Map(order.map((id, i) => [id, i]));

  const existing = await tx.select().from(lessons).where(eq(lessons.goalId, goalId));
  const links = existing.length
    ? await tx
        .select()
        .from(lessonKps)
        .where(
          inArray(
            lessonKps.lessonId,
            existing.map((l) => l.id),
          ),
        )
    : [];
  const covered = new Set(links.map((l) => l.kpId));

  for (const lesson of existing) {
    const kps = links.filter((l) => l.lessonId === lesson.id).map((l) => byId.get(l.kpId)!);
    if (!kps.length) {
      await tx.delete(lessons).where(eq(lessons.id, lesson.id));
      continue;
    }
    await tx
      .update(lessons)
      .set({
        sort: Math.min(...kps.map((k) => position.get(k.id)!)),
        estMinutes: kps.reduce((s, k) => s + k.estMinutes, 0),
        ...(lesson.status === "pending" ? { title: kps.map((k) => k.name).join("、") } : {}),
      })
      .where(eq(lessons.id, lesson.id));
  }

  const groups = groupLessons(order.filter((id) => !covered.has(id)).map((id) => byId.get(id)!));
  for (const group of groups) {
    const [row] = await tx
      .insert(lessons)
      .values({
        userId: goal.userId,
        goalId,
        title: group.map((k) => k.name).join("、"),
        sort: position.get(group[0].id)!,
        estMinutes: group.reduce((s, k) => s + k.estMinutes, 0),
      })
      .returning({ id: lessons.id });
    await tx.insert(lessonKps).values(group.map((k) => ({ lessonId: row.id, kpId: k.id })));
  }
}
