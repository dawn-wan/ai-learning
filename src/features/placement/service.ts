import { and, desc, eq } from "drizzle-orm";
import { nextProbe, PLACEMENT, placementWarmup } from "@/core/placement";
import { getDb } from "@/db";
import { attempts, practiceSessions } from "@/db/schema";
import { getGoal } from "@/features/goals/service";
import type { GoalSpec } from "@/features/goals/spec";
import { enqueueJob } from "@/features/jobs/service";
import { isWrong } from "@/features/mistakes/sync";
import { listLessons } from "@/features/lessons/service";
import { pickFromBank } from "@/features/practice/select";
import { createSession, sessionJobKey } from "@/features/practice/service";
import type { SessionItem } from "@/features/practice/types";
import { generateQuestions } from "@/features/questions/pipeline";
import { loadMastery } from "@/features/progress/queries";
import { loadSyllabus } from "@/features/syllabus/service";
import { lessonAdvice, loadPlacementOutcome } from "./outcome";
import { AppError } from "@/lib/errors";
import { mapLimit } from "@/lib/map-limit";

/** 不用判断题：猜对的可能太大，会把不会的当成会 */
const TYPES = ["single", "fill"] as const;

const loadPoints = async (syllabusId: string) => {
  const { points, edges, modules } = await loadSyllabus(syllabusId);
  return {
    modules,
    edges,
    points: points.map((p) => ({ id: p.id, moduleId: p.parentId!, weight: p.weight })),
  };
};

export async function latestPlacement(goalId: string) {
  const [row] = await getDb()
    .select({ id: practiceSessions.id, status: practiceSessions.status })
    .from(practiceSessions)
    .where(and(eq(practiceSessions.goalId, goalId), eq(practiceSessions.mode, "placement")))
    .orderBy(desc(practiceSessions.createdAt))
    .limit(1);
  return row ?? null;
}

export async function startPlacement(userId: string, goalId: string) {
  const goal = await getGoal(userId, goalId);
  const open = await latestPlacement(goalId);
  if (open && open.status !== "submitted") return { id: open.id };
  const { points, edges } = await loadPoints(goal.syllabusId);
  const first = nextProbe(points, edges, []);
  if (!first) throw new AppError("图谱里还没有知识点");
  return createSession(userId, {
    goalId,
    mode: "placement",
    title: "摸底测试",
    // 第一题留空，触发后台准备题目
    items: [{ ...first, type: TYPES[0], questionId: null }],
  });
}

/** 开始前先给最可能考到的知识点各准备一道题，减少中途等待。 */
export async function warmupPlacement(
  userId: string,
  spec: GoalSpec,
  syllabusId: string,
  report: (progress: number, stage: string) => Promise<void>,
) {
  const { points } = await loadPoints(syllabusId);
  const slots = placementWarmup(points).map((kpId, i) => ({
    kpId,
    type: TYPES[i % TYPES.length],
    difficulty: PLACEMENT.startDifficulty,
  }));
  const missing = (await pickFromBank(userId, slots, { anyType: true })).filter(
    (s) => !s.questionId,
  );
  let done = 0;
  await mapLimit(missing, 3, async ({ kpId, type, difficulty }) => {
    await generateQuestions(userId, spec, { kpId, type, difficulty, count: 1 });
    await report(++done / (missing.length + 1), `准备题目 ${done} / ${missing.length}`);
  });
}

/** 答完一题后决定下一题。没有下一题时不再追加，由用户结束。 */
export async function advancePlacement(userId: string, sessionId: string) {
  const db = getDb();
  const [session] = await db
    .select()
    .from(practiceSessions)
    .where(eq(practiceSessions.id, sessionId));
  const done = await db.select().from(attempts).where(eq(attempts.sessionId, sessionId));
  const probes = session.items.flatMap((i) => {
    const a = done.find((x) => x.questionId === i.questionId);
    return a ? [{ kpId: i.kpId, difficulty: i.difficulty, correct: !isWrong(a) }] : [];
  });
  // 还有没答的题，说明是重复提交
  if (probes.length < session.items.length) return;
  const goal = await getGoal(userId, session.goalId);
  const { points, edges } = await loadPoints(goal.syllabusId);
  const next = nextProbe(points, edges, probes);
  if (!next) return;
  const slot: SessionItem = {
    ...next,
    type: TYPES[probes.length % TYPES.length],
    questionId: null,
  };
  const [item] = await pickFromBank(userId, [slot], { anyType: true });
  await db
    .update(practiceSessions)
    .set({
      items: [...session.items, item],
      status: item.questionId ? "active" : "preparing",
    })
    .where(eq(practiceSessions.id, sessionId));
  if (!item.questionId) {
    await enqueueJob(userId, "session_prepare", { sessionId }, sessionJobKey(sessionId));
  }
}

/** 摸底结果：每个模块测了几个、会几个，以及哪些课可以跳过、哪些重点学。 */
export async function placementSummary(userId: string, sessionId: string, goalId: string) {
  const goal = await getGoal(userId, goalId);
  const [{ modules, edges }, [session], done, mastery, lessons] = await Promise.all([
    loadPoints(goal.syllabusId),
    getDb().select().from(practiceSessions).where(eq(practiceSessions.id, sessionId)),
    getDb().select().from(attempts).where(eq(attempts.sessionId, sessionId)),
    loadMastery(goalId),
    listLessons(goalId),
  ]);
  const outcome = await loadPlacementOutcome(goalId, edges, mastery);
  const titles = (advice: "skip" | "focus") =>
    lessons.filter((l) => lessonAdvice(l, outcome) === advice).map((l) => l.title);
  const results = new Map(
    session.items.flatMap((i) => {
      const a = done.find((x) => x.questionId === i.questionId && !x.voided);
      return a ? [[i.kpId, !isWrong(a)] as const] : [];
    }),
  );
  const summary = modules.map((m) => ({
    id: m.id,
    name: m.name,
    total: m.points.length,
    right: m.points.filter((p) => results.get(p.id) === true).map((p) => p.name),
    wrong: m.points.filter((p) => results.get(p.id) === false).map((p) => p.name),
  }));
  return {
    modules: summary,
    skip: titles("skip"),
    focus: titles("focus"),
    lessons: lessons.length,
  };
}
