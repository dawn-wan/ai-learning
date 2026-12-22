import { and, count, eq, inArray, max, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { attempts, questionKps, questions } from "@/db/schema";
import type { QuestionType } from "@/features/questions/types";
import type { SessionItem } from "./types";

type Slot = { kpId: string; type: QuestionType; difficulty: number };

/** 练习的题型搭配：客观题为主，题量够多时加入解答题。 */
const MIX: QuestionType[] = [
  "single",
  "fill",
  "judge",
  "single",
  "solve",
  "fill",
  "multiple",
  "single",
  "fill",
  "solve",
];

export function planSlots(
  kpIds: string[],
  total: number,
  opts: { difficulty: number; types?: QuestionType[] },
): Slot[] {
  const mix = opts.types?.length ? opts.types : MIX;
  return Array.from({ length: total }, (_, i) => ({
    kpId: kpIds[i % kpIds.length],
    type: mix[i % mix.length],
    difficulty: opts.difficulty,
  }));
}

/**
 * 从题库给每个位置选题：只选没做过的，难度相差不超过 1，优先通过校验的。
 * 选不到的留空，由后台任务出题。reuse 为 true 时允许选做过的（最久没做的优先），
 * anyType 为 true 时题型不同也可以（同题型优先）。
 */
export async function pickFromBank<T extends SessionItem | Slot>(
  userId: string,
  slots: T[],
  opts: { reuse?: boolean; exclude?: string[]; anyType?: boolean } = {},
): Promise<(T & { questionId: string | null })[]> {
  const kpIds = [...new Set(slots.map((s) => s.kpId))];
  if (!kpIds.length) return [];
  const rows = await getDb()
    .select({
      id: questions.id,
      kpId: questionKps.kpId,
      type: questions.type,
      difficulty: questions.difficulty,
      status: questions.verifyStatus,
      done: count(attempts.id),
      lastAt: max(attempts.submittedAt),
    })
    .from(questions)
    .innerJoin(
      questionKps,
      and(eq(questionKps.questionId, questions.id), eq(questionKps.isPrimary, true)),
    )
    .leftJoin(attempts, eq(attempts.questionId, questions.id))
    .where(
      and(
        eq(questions.userId, userId),
        inArray(questionKps.kpId, kpIds),
        ne(questions.verifyStatus, "voided"),
        // 错题强化专用的变式题不混进普通练习
        sql`${questions.variantOf} is null`,
        // 已经放进卷子、还没考完的题，不能提前在练习里做到
        sql`not exists (select 1 from practice_sessions s
          where s.mode = 'exam' and s.status <> 'submitted' and s.user_id = ${userId}
          and s.items @> jsonb_build_array(jsonb_build_object('questionId', ${questions.id})))`,
      ),
    )
    .groupBy(questions.id, questionKps.kpId);
  const used = new Set([
    ...(opts.exclude ?? []),
    ...slots.flatMap((s) => ("questionId" in s && s.questionId ? [s.questionId] : [])),
  ]);
  return slots.map((slot) => {
    if ("questionId" in slot && slot.questionId) return { ...slot, questionId: slot.questionId };
    // 错题的衍生题围绕原题生成，不能用普通题代替
    if ("mistakeId" in slot && slot.mistakeId) return { ...slot, questionId: null };
    const [best] = rows
      .filter(
        (r) =>
          r.kpId === slot.kpId &&
          !used.has(r.id) &&
          (opts.reuse
            ? true
            : r.done === 0 &&
              (opts.anyType || r.type === slot.type) &&
              Math.abs(r.difficulty - slot.difficulty) <= 1),
      )
      .sort(
        (a, b) =>
          Number(a.type !== slot.type) - Number(b.type !== slot.type) ||
          (a.lastAt?.getTime() ?? 0) - (b.lastAt?.getTime() ?? 0) ||
          Number(a.status === "doubtful") - Number(b.status === "doubtful") ||
          Math.abs(a.difficulty - slot.difficulty) - Math.abs(b.difficulty - slot.difficulty),
      );
    if (!best) return { ...slot, questionId: null };
    used.add(best.id);
    return { ...slot, questionId: best.id };
  });
}
