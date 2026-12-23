import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { pickable, planPaper } from "@/core/exam";
import { getDb } from "@/db";
import { practiceSessions, questionKps, questions } from "@/db/schema";
import { getGoal } from "@/features/goals/service";
import { enqueueJob } from "@/features/jobs/service";
import { generateQuestions } from "@/features/questions/pipeline";
import type { SessionItem } from "@/features/practice/types";
import { loadSyllabus } from "@/features/syllabus/service";
import { AppError, notFound } from "@/lib/errors";
import { mapLimit } from "@/lib/map-limit";
import type { JobContext } from "@/worker/types";
import { getBlueprint, type Blueprint } from "./blueprints";
import { submitOverdue } from "./service";

/** 这么多天内做过的题不出现在考卷里 */
export const FRESH_DAYS = 30;
const GENERATE_CONCURRENCY = 3;
/** 一个知识点出不出合格的题时，换知识点再试的轮数 */
const ROUNDS = 3;

export const paperJobKey = (sessionId: string) => `session:${sessionId}`;

/** 能用于考试的题：通过校验、近 30 天没做过、没有被另一张还没考完的卷子占用。 */
async function examBank(userId: string, syllabusId: string, sessionId?: string) {
  return getDb()
    .select({
      id: questions.id,
      kpId: questionKps.kpId,
      type: questions.type,
      difficulty: questions.difficulty,
    })
    .from(questions)
    .innerJoin(
      questionKps,
      and(eq(questionKps.questionId, questions.id), eq(questionKps.isPrimary, true)),
    )
    .where(
      and(
        eq(questions.userId, userId),
        eq(questions.syllabusId, syllabusId),
        eq(questions.verifyStatus, "verified"),
        // 错题强化专用的变式题和原题太像，不用来考试
        isNull(questions.variantOf),
        sql`not exists (select 1 from attempts a where a.question_id = ${questions.id}
          and a.submitted_at > now() - make_interval(days => ${FRESH_DAYS}))`,
        sql`not exists (select 1 from practice_sessions s
          where s.mode = 'exam' and s.status <> 'submitted' and s.user_id = ${userId}
          and s.id is distinct from ${sessionId ?? null}::uuid
          and s.items @> jsonb_build_array(jsonb_build_object('questionId', ${questions.id})))`,
      ),
    );
}

async function compose(userId: string, b: Blueprint) {
  const goal = await getGoal(userId, b.goalId);
  const { points } = await loadSyllabus(goal.syllabusId);
  if (!points.length) throw new AppError("这个目标还没有知识点，不能组卷");
  return planPaper({
    sections: b.sections,
    points: points.map((p) => ({ id: p.id, moduleId: p.parentId!, weight: p.weight })),
    bank: await examBank(userId, goal.syllabusId),
  });
}

/** 按现在的题库组卷，大约还要新出几道题。 */
export const missingCount = async (userId: string, b: Blueprint) =>
  (await compose(userId, b)).filter((s) => !s.questionId).length;

/** 组一张新卷子。同一个目标有没考完的卷子时，继续用那一张。 */
export async function createExam(userId: string, blueprintId: string): Promise<{ id: string }> {
  const b = await getBlueprint(userId, blueprintId);
  if (!b.confirmed) throw new AppError("请先核对并确认考试蓝图");
  await submitOverdue();
  const items: SessionItem[] = await compose(userId, b);
  const ready = items.every((i) => i.questionId);
  const { row, created } = await getDb().transaction(async (tx) => {
    // 连点两下时只组一张
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`exam:${b.goalId}`}, 0))`);
    const [open] = await tx
      .select({ id: practiceSessions.id })
      .from(practiceSessions)
      .where(
        and(
          eq(practiceSessions.goalId, b.goalId),
          eq(practiceSessions.mode, "exam"),
          ne(practiceSessions.status, "submitted"),
        ),
      )
      .limit(1);
    if (open) return { row: open, created: false };
    const [row] = await tx
      .insert(practiceSessions)
      .values({
        userId,
        goalId: b.goalId,
        blueprintId: b.id,
        durationMin: b.durationMin,
        mode: "exam",
        title: b.name,
        items,
        status: ready ? "active" : "preparing",
      })
      .returning({ id: practiceSessions.id });
    return { row, created: true };
  });
  if (created && !ready) {
    await enqueueJob(userId, "exam_prepare", { sessionId: row.id }, paperJobKey(row.id));
  }
  return { id: row.id };
}

/**
 * 给空缺的位置出题。考试只收通过校验的题，题数和分值不能变，
 * 所以某个知识点出不来时在同一模块里换一个知识点再试。
 */
export async function prepareExam({ userId, input, report }: JobContext<"exam_prepare">) {
  const db = getDb();
  const [session] = await db
    .select()
    .from(practiceSessions)
    .where(and(eq(practiceSessions.id, input.sessionId), eq(practiceSessions.userId, userId)));
  // 准备期间被放弃的卷子已经删除
  if (!session || session.status !== "preparing") return;
  const goal = await getGoal(userId, session.goalId);
  const { points } = await loadSyllabus(goal.syllabusId);
  const moduleOf = new Map(points.map((p) => [p.id, p.parentId]));
  const items = session.items.map((i) => ({ ...i }));
  const tried = new Map(items.map((i) => [i, new Set([i.kpId])]));

  /** 从题库补上空缺，返回还缺的位置 */
  const fill = async () => {
    const bank = await examBank(userId, goal.syllabusId, session.id);
    const used = new Set(items.flatMap((i) => i.questionId ?? []));
    const missing = items.filter((item) => {
      if (item.questionId) return false;
      const [q] = pickable(bank, item, used);
      if (!q) return true;
      item.questionId = q.id;
      used.add(q.id);
      return false;
    });
    await db
      .update(practiceSessions)
      .set({ items, ...(missing.length ? {} : { status: "active" as const }) })
      .where(and(eq(practiceSessions.id, session.id), eq(practiceSessions.status, "preparing")));
    return missing;
  };

  let missing = await fill();
  const total = missing.length;
  for (let round = 0; round < ROUNDS && missing.length; round++) {
    if (round) {
      const taken = new Map<string, number>();
      for (const i of items) taken.set(i.kpId, (taken.get(i.kpId) ?? 0) + 1);
      for (const item of missing) {
        const seen = tried.get(item)!;
        const [next] = points
          .filter((p) => moduleOf.get(p.id) === moduleOf.get(item.kpId) && !seen.has(p.id))
          .sort((a, b) => (taken.get(a.id) ?? 0) - (taken.get(b.id) ?? 0) || b.weight - a.weight);
        if (!next) continue;
        item.kpId = next.id;
        seen.add(next.id);
        taken.set(next.id, (taken.get(next.id) ?? 0) + 1);
      }
    }
    const groups = [
      ...Map.groupBy(missing, (i) => [i.kpId, i.type, i.difficulty].join("/")).values(),
    ];
    let done = 0;
    const base = total - missing.length;
    const errors: unknown[] = [];
    await mapLimit(groups, GENERATE_CONCURRENCY, async (group) => {
      const { kpId, type, difficulty } = group[0];
      try {
        // 已经失败过就不再继续花钱
        if (errors.length) return;
        const req = { kpId, type, difficulty, count: group.length };
        const ids = await generateQuestions(userId, goal.spec, req);
        done += Math.min(ids.length, group.length);
        await report((base + done) / total, `已出 ${base + done} / ${total} 题`);
      } catch (e) {
        errors.push(e);
      }
    });
    // 出好的题先放进卷子，失败后重试不用重来
    missing = await fill();
    if (errors.length) throw errors[0];
  }
  if (missing.length) {
    throw new AppError(
      `还差 ${missing.length} 题没有通过校验。已经出好的题会保留，可以重试；多次失败时请换一个更强的出题模型`,
    );
  }
}

/** 放弃还没开始的卷子。已经开始的只能交卷。 */
export async function discardExam(userId: string, id: string) {
  const own = and(
    eq(practiceSessions.id, id),
    eq(practiceSessions.userId, userId),
    eq(practiceSessions.mode, "exam"),
  );
  if (!(await getDb().$count(practiceSessions, own))) throw notFound("考试");
  const rows = await getDb()
    .delete(practiceSessions)
    .where(
      and(
        own,
        isNull(practiceSessions.startedAt),
        inArray(practiceSessions.status, ["preparing", "active"]),
      ),
    )
    .returning({ id: practiceSessions.id });
  if (!rows.length) throw new AppError("考试已经开始，不能放弃，只能交卷", 409);
}
