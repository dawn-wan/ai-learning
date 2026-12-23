import { and, asc, count, eq, inArray, isNotNull, max } from "drizzle-orm";
import { z } from "zod";
import { distributeWeights } from "@/core/weights";
import { getDb, type Tx } from "@/db";
import { goals, kpEdges, knowledgePoints, lessonKps, lessons, syllabi } from "@/db/schema";
import { syncLessons } from "@/features/lessons/sync";
import { AppError, notFound } from "@/lib/errors";

export type KnowledgePoint = typeof knowledgePoints.$inferSelect;

export async function loadSyllabus(syllabusId: string, tx: Tx = getDb()) {
  const [rows, edges] = await Promise.all([
    tx
      .select()
      .from(knowledgePoints)
      .where(eq(knowledgePoints.syllabusId, syllabusId))
      .orderBy(asc(knowledgePoints.sort), asc(knowledgePoints.createdAt)),
    tx.select().from(kpEdges).where(eq(kpEdges.syllabusId, syllabusId)),
  ]);
  const modules = rows
    .filter((r) => r.level === "module")
    .map((m) => ({ ...m, points: rows.filter((p) => p.parentId === m.id) }));
  return {
    modules,
    /** 按「模块顺序 → 模块内顺序」排好的知识点 */
    points: modules.flatMap((m) => m.points),
    edges: edges.map((e) => ({ from: e.fromKpId, to: e.toKpId, confidence: e.confidence })),
  };
}

/** 增删知识点或改重要程度后，重新分配权重。 */
export async function recalcWeights(syllabusId: string, tx: Tx) {
  const { modules } = await loadSyllabus(syllabusId, tx);
  const weights = distributeWeights(modules);
  for (const row of modules.flatMap((m) => [m, ...m.points])) {
    const weight = weights.get(row.id);
    // 空模块保留原来的权重，等加入知识点后再参与分配
    if (weight === undefined || Math.abs(weight - row.weight) < 1e-9) continue;
    await tx.update(knowledgePoints).set({ weight }).where(eq(knowledgePoints.id, row.id));
  }
}

/** 图谱内容变化后的统一收尾：权重、版本、各目标的课程目录。 */
export async function afterSyllabusChange(syllabusId: string, tx: Tx) {
  await recalcWeights(syllabusId, tx);
  const users = await tx
    .select({ id: goals.id })
    .from(goals)
    .where(eq(goals.syllabusId, syllabusId));
  for (const g of users) await syncLessons(g.id, tx);
}

async function getPoint(userId: string, id: string) {
  const [kp] = await getDb()
    .select()
    .from(knowledgePoints)
    .where(and(eq(knowledgePoints.id, id), eq(knowledgePoints.userId, userId)));
  if (!kp) throw notFound("知识点");
  return kp;
}

export const kpInput = z.object({
  name: z.string().trim().min(1, "请填写名称").max(80),
  description: z.string().trim().max(1000).default(""),
  requirement: z.string().trim().max(500).default(""),
  importance: z.number().int().min(1).max(5).default(3),
  estMinutes: z.number().int().min(5).max(120).default(20),
});

export const kpCreateInput = kpInput.extend({
  /** 不传表示新建模块 */
  parentId: z.uuid().nullable(),
});

export async function createPoint(
  userId: string,
  syllabusId: string,
  input: z.infer<typeof kpCreateInput>,
) {
  const db = getDb();
  const [s] = await db
    .select()
    .from(syllabi)
    .where(and(eq(syllabi.id, syllabusId), eq(syllabi.userId, userId)));
  if (!s) throw notFound("知识点图谱");
  if (input.parentId) {
    const parent = await getPoint(userId, input.parentId);
    if (parent.level !== "module" || parent.syllabusId !== syllabusId) {
      throw new AppError("知识点只能加在本图谱的模块下");
    }
  }
  return db.transaction(async (tx) => {
    const siblings = await tx
      .select({ last: max(knowledgePoints.sort), n: count() })
      .from(knowledgePoints)
      .where(
        and(
          eq(knowledgePoints.syllabusId, syllabusId),
          input.parentId
            ? eq(knowledgePoints.parentId, input.parentId)
            : eq(knowledgePoints.level, "module"),
        ),
      );
    const [row] = await tx
      .insert(knowledgePoints)
      .values({
        userId,
        syllabusId,
        ...input,
        level: input.parentId ? "point" : "module",
        // 新模块先按平均占比，用户可以通过知识点的重要程度再调整
        weight: input.parentId ? 0 : 100 / Math.max(1, siblings[0].n),
        sort: (siblings[0].last ?? -1) + 1,
        source: "user_confirmed",
      })
      .returning({ id: knowledgePoints.id });
    await afterSyllabusChange(syllabusId, tx);
    return row;
  });
}

export async function updatePoint(userId: string, id: string, input: z.infer<typeof kpInput>) {
  const kp = await getPoint(userId, id);
  await getDb().transaction(async (tx) => {
    await tx
      .update(knowledgePoints)
      .set({ ...input, source: kp.source === "official" ? "official" : "user_confirmed" })
      .where(eq(knowledgePoints.id, id));
    await afterSyllabusChange(kp.syllabusId, tx);
  });
}

/** 和相邻的同级节点交换位置。 */
export async function movePoint(userId: string, id: string, direction: "up" | "down") {
  const kp = await getPoint(userId, id);
  await getDb().transaction(async (tx) => {
    const { modules } = await loadSyllabus(kp.syllabusId, tx);
    const list: KnowledgePoint[] =
      kp.level === "module" ? modules : modules.find((m) => m.id === kp.parentId)!.points;
    const order = list.map((x) => x.id);
    const i = order.indexOf(id);
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    for (const [sort, x] of order.entries()) {
      await tx.update(knowledgePoints).set({ sort }).where(eq(knowledgePoints.id, x));
    }
    await afterSyllabusChange(kp.syllabusId, tx);
  });
}

/** 删除前告诉用户会影响什么。 */
export async function deleteImpact(userId: string, id: string) {
  const kp = await getPoint(userId, id);
  const db = getDb();
  const children = await db
    .select({ id: knowledgePoints.id })
    .from(knowledgePoints)
    .where(eq(knowledgePoints.parentId, id));
  const ids = [kp.id, ...children.map((c) => c.id)];
  const [lessonRow] = await db
    .select({ n: count() })
    .from(lessonKps)
    .innerJoin(lessons, eq(lessonKps.lessonId, lessons.id))
    .where(and(inArray(lessonKps.kpId, ids), eq(lessons.status, "ready")));
  const [edgeRow] = await db
    .select({ n: count() })
    .from(kpEdges)
    .where(inArray(kpEdges.fromKpId, ids));
  return { name: kp.name, points: children.length, lessons: lessonRow.n, dependents: edgeRow.n };
}

export async function deletePoint(userId: string, id: string) {
  const kp = await getPoint(userId, id);
  await getDb().transaction(async (tx) => {
    await tx.delete(knowledgePoints).where(eq(knowledgePoints.id, id));
    await afterSyllabusChange(kp.syllabusId, tx);
  });
}

export async function confirmSyllabus(userId: string, syllabusId: string) {
  const own = and(eq(syllabi.id, syllabusId), eq(syllabi.userId, userId));
  if (!(await getDb().$count(syllabi, own))) throw notFound("知识图谱");
  await getDb()
    .update(knowledgePoints)
    .set({ source: "user_confirmed" })
    .where(
      and(
        eq(knowledgePoints.syllabusId, syllabusId),
        eq(knowledgePoints.userId, userId),
        eq(knowledgePoints.source, "ai_unverified"),
      ),
    );
}

export async function countUnverified(syllabusId: string) {
  const [row] = await getDb()
    .select({ n: count() })
    .from(knowledgePoints)
    .where(
      and(
        eq(knowledgePoints.syllabusId, syllabusId),
        isNotNull(knowledgePoints.parentId),
        eq(knowledgePoints.source, "ai_unverified"),
      ),
    );
  return row.n;
}
