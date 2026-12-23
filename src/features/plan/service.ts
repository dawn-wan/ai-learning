import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { examDue } from "@/core/exam";
import { withDefaultPrerequisites } from "@/core/graph";
import {
  feasibility,
  phaseOf,
  planDay,
  PHASES,
  streak,
  type Phase,
  type PlanInput,
} from "@/core/schedule";
import { batchSize, remainingToday, replayTraining } from "@/core/strengthen";
import { getDb, type Tx } from "@/db";
import {
  attempts,
  dailyTasks,
  lessonKps,
  lessons,
  mistakes,
  practiceSessions,
  questions,
  users,
} from "@/db/schema";
import { blueprintFacts, listBlueprints } from "@/features/exams/blueprints";
import { createExam } from "@/features/exams/paper";
import { getGoal, today as todayOf } from "@/features/goals/service";
import { startTraining } from "@/features/mistakes/service";
import { lessonAdvice, loadPlacementOutcome } from "@/features/placement/outcome";
import { startPractice, startStageQuiz } from "@/features/practice/service";
import { pointPriorities, weakPoints } from "@/features/progress/priority";
import { loadMastery, type KpMastery } from "@/features/progress/queries";
import { dueCards, startReview } from "@/features/review/service";
import { loadSyllabus } from "@/features/syllabus/service";
import { AppError, notFound } from "@/lib/errors";
import { daysBetween, localDate, weekday } from "@/lib/time";
import type { TaskPayload, TaskType } from "./types";

type Goal = Awaited<ReturnType<typeof getGoal>>;
type Task = typeof dailyTasks.$inferSelect;

/** 低于这个掌握度，不开始学依赖它的新课 */
const READY_MASTERY = 0.6;
const REVIEW_MINUTES = 2;
const RELEARN_MINUTES = 10;
const PRACTICE_MINUTES = 10;
const PRACTICE_QUESTIONS = 5;
const STAGE_MINUTES = 20;
/** 做过题的知识点不到这么多时，不安排阶段小测 */
const STAGE_MIN_POINTS = 3;
const STAGE_MAX_POINTS = 10;
/** 摸底没做对的课，优先级提高的倍数 */
const FOCUS_BOOST = 2;
/** 剩余时间少于这个就不再补充任务 */
const MIN_FILL = 5;

/** 前置是否具备：做过题的看掌握度，没做过题的看课程是否学完、摸底是否说明已经会。 */
const isReady = (state: KpMastery | undefined, learned: boolean) =>
  state ? state.status !== "weak" && state.mastery >= READY_MASTERY : learned;

async function loadLessons(goalId: string, tx: Tx) {
  const rows = await tx
    .select()
    .from(lessons)
    .where(eq(lessons.goalId, goalId))
    .orderBy(asc(lessons.sort));
  const links = await tx
    .select({ lessonId: lessonKps.lessonId, kpId: lessonKps.kpId })
    .from(lessonKps)
    .innerJoin(lessons, eq(lessonKps.lessonId, lessons.id))
    .where(eq(lessons.goalId, goalId));
  return rows.map((l) => ({
    ...l,
    kpIds: links.filter((k) => k.lessonId === l.id).map((k) => k.kpId),
  }));
}

/** 收集今天可以安排的内容。 */
async function collect(userId: string, goal: Goal, date: string, now: Date, tx: Tx) {
  const { points, edges } = await loadSyllabus(goal.syllabusId, tx);
  const rows = await loadLessons(goal.id, tx);
  const wrong = await tx
    .select({ mistake: mistakes, estSeconds: questions.estSeconds })
    .from(mistakes)
    .innerJoin(questions, eq(mistakes.questionId, questions.id))
    .where(and(eq(mistakes.goalId, goal.id), inArray(mistakes.status, ["open", "training"])));
  const [mastery, due] = await Promise.all([
    loadMastery(goal.id, now),
    dueCards(userId, goal.id, now),
  ]);
  const outcome = await loadPlacementOutcome(goal.id, edges, mastery, tx);
  const priority = pointPriorities(points, edges, mastery);
  const required = withDefaultPrerequisites(
    points.map((p) => ({ id: p.id, moduleId: p.parentId })),
    edges,
  );
  const list = rows.map((l) => ({ ...l, advice: lessonAdvice(l, outcome) }));
  const learned = new Set([
    ...list.filter((l) => l.completedAt).flatMap((l) => l.kpIds),
    ...(outcome?.known ?? []),
  ]);
  const pending = list.filter((l) => !l.completedAt && l.advice !== "skip");
  // 摸底没做对、课还没学的：先学课，不急着练。已经会的：等新课学完再巩固
  const later = new Set([
    ...pending.filter((l) => l.advice === "focus").flatMap((l) => l.kpIds),
    ...(pending.length && outcome ? outcome.known : []),
  ]);

  // 需要练习的知识点：做过题但还没到掌握。薄弱的前置排在它前面
  const practice: string[] = [];
  const add = (id: string) => {
    if (practice.includes(id)) return;
    for (const e of edges) {
      if (e.to === id && mastery.get(e.from)?.status === "weak") add(e.from);
    }
    practice.push(id);
  };
  weakPoints(points, mastery, priority)
    .filter((p) => !later.has(p.id))
    .forEach((p) => add(p.id));

  return {
    points: new Map(points.map((p) => [p.id, p])),
    mastery,
    priority,
    outcome,
    lessons: list,
    due,
    practice,
    mistakes: wrong.map(({ mistake, estSeconds }) => ({
      ...mistake,
      minutes:
        mistake.stage === "relearn"
          ? RELEARN_MINUTES
          : Math.max(
              3,
              Math.round(
                (Math.min(
                  batchSize(replayTraining(mistake.events)),
                  remainingToday(mistake.events, date),
                ) *
                  estSeconds *
                  1.5) /
                  60,
              ),
            ),
      available: mistake.stage === "relearn" || remainingToday(mistake.events, date) > 0,
    })),
    openLessons: pending.filter((l) =>
      l.kpIds.every((id) =>
        required
          .filter((e) => e.to === id && !l.kpIds.includes(e.from))
          .every((e) => isReady(mastery.get(e.from), learned.has(e.from))),
      ),
    ),
  };
}

type Draft = {
  type: TaskType;
  payload: TaskPayload;
  title: string;
  reason: string;
  estMinutes: number;
};

/**
 * 阶段小测（学习期）或模考（强化期、冲刺期）。到了间隔才安排，每天最多一次。
 * 模考要求有确认过的蓝图，没有时返回 needBlueprint，由页面提醒。
 */
async function planExam(
  goal: Goal,
  phase: Phase,
  date: string,
  tz: string,
  mastery: Map<string, KpMastery>,
  tx: Tx,
): Promise<{ draft: Draft | null; needBlueprint: boolean }> {
  const none = { draft: null, needBlueprint: false };
  if (!goal.examDate) return none;
  const learning = phase === "learn";
  const [last] = await tx
    .select({ at: practiceSessions.submittedAt })
    .from(practiceSessions)
    .where(
      and(
        eq(practiceSessions.goalId, goal.id),
        inArray(practiceSessions.mode, learning ? ["stage", "exam"] : ["exam"]),
        eq(practiceSessions.status, "submitted"),
      ),
    )
    .orderBy(desc(practiceSessions.submittedAt))
    .limit(1);
  // 学习期从建立目标开始算间隔，第一次小测在两周之后
  const from = last?.at ?? (learning ? goal.createdAt : null);
  const sinceLast = from ? daysBetween(localDate(tz, from), date) : null;
  if (!examDue({ phase, sinceLast, daysToExam: daysBetween(date, goal.examDate) })) return none;
  const gap = last ? `距离上次 ${sinceLast} 天` : "还没有考过";

  if (learning) {
    const kpIds = [...mastery.values()]
      .sort((a, b) => (b.lastAttemptAt?.getTime() ?? 0) - (a.lastAttemptAt?.getTime() ?? 0))
      .slice(0, STAGE_MAX_POINTS)
      .map((s) => s.kpId);
    if (kpIds.length < STAGE_MIN_POINTS) return none;
    return {
      needBlueprint: false,
      draft: {
        type: "stage",
        payload: { kpIds },
        title: `阶段小测：最近学过的 ${kpIds.length} 个知识点`,
        reason: `学习期每两周检查一次，${gap}`,
        estMinutes: Math.min(STAGE_MINUTES, goal.dailyMinutes),
      },
    };
  }
  const blueprint = (await listBlueprints(goal.id)).find((b) => b.confirmed);
  if (!blueprint) return { draft: null, needBlueprint: true };
  const { durationMin, total } = blueprintFacts(blueprint);
  const long = durationMin > goal.dailyMinutes;
  return {
    needBlueprint: false,
    draft: {
      type: "exam",
      payload: { blueprintId: blueprint.id },
      title: `模考：${blueprint.name}（${total} 分）`,
      reason: `${PHASES[phase].label}要定期模考，${gap}${long ? "。时长超过平时的安排，今天只做这一项" : ""}`,
      estMinutes: durationMin,
    },
  };
}

/** 把排程结果写成任务，每条附上理由。 */
function describe(
  goal: Goal,
  data: Awaited<ReturnType<typeof collect>>,
  plan: ReturnType<typeof planDay>,
): Draft[] {
  const minutes = (list: { minutes: number }[]) => list.reduce((s, x) => s + x.minutes, 0);
  const name = (id: string) => data.points.get(id)?.name ?? "";
  /** 占多少分；不是考试时说占比 */
  const worth = (kpIds: string[]) => {
    const w = [...new Set(kpIds)].reduce((s, id) => s + (data.points.get(id)?.weight ?? 0), 0);
    const total = goal.spec.totalScore;
    return goal.type === "exam" && total
      ? `占考试约 ${Math.max(1, Math.round((w * total) / 100))} 分`
      : `占全部内容约 ${Math.max(1, Math.round(w))}%`;
  };
  const drafts: Draft[] = [];
  if (plan.reviews.length) {
    const cards = plan.reviews.map((r) => data.due.find((c) => c.id === r.id)!);
    const names = [...new Set(cards.map((c) => c.name))];
    drafts.push({
      type: "review",
      payload: { cardIds: cards.map((c) => c.id) },
      title: `复习 ${cards.length} 项：${names.slice(0, 3).join("、")}${names.length > 3 ? " 等" : ""}`,
      reason: `到了复习日期，最容易忘的一项记忆保持率约 ${Math.round(cards[0].retrievability * 100)}%`,
      estMinutes: minutes(plan.reviews),
    });
  }
  const picked = plan.mistakes.map((r) => ({
    ...data.mistakes.find((m) => m.id === r.id)!,
    minutes: r.minutes,
  }));
  for (const m of picked.filter((x) => x.stage === "relearn")) {
    drafts.push({
      type: "relearn",
      payload: {
        mistakeIds: [m.id],
        lessonId: data.lessons.find((l) => l.kpIds.includes(m.kpId))?.id,
      },
      title: `回看讲解：${name(m.kpId)}`,
      reason: "同类题累计做错 2 道，先把讲解看明白再继续练",
      estMinutes: m.minutes,
    });
  }
  const train = picked.filter((x) => x.stage !== "relearn");
  if (train.length) {
    const kpIds = train.map((m) => m.kpId);
    drafts.push({
      type: "mistake",
      payload: { mistakeIds: train.map((m) => m.id) },
      title: `强化 ${train.length} 道错题：${[...new Set(kpIds.map(name))].slice(0, 3).join("、")}`,
      reason: `之前做错、还没攻克，相关知识点${worth(kpIds)}`,
      estMinutes: minutes(train),
    });
  }
  for (const p of plan.points) {
    const s = data.mastery.get(p.id)!;
    drafts.push({
      type: "practice",
      payload: { kpIds: [p.id] },
      title: `练习：${name(p.id)}`,
      reason: `掌握度 ${Math.round(s.mastery * 100)}%，${s.status === "weak" ? "比较薄弱" : "还不稳固"}，${worth([p.id])}`,
      estMinutes: p.minutes,
    });
  }
  for (const l of plan.lessons) {
    const lesson = data.lessons.find((x) => x.id === l.id)!;
    const partial = l.minutes < lesson.estMinutes;
    drafts.push({
      type: "lesson",
      payload: { lessonId: l.id },
      title: lesson.title,
      reason: `${partial ? `这一课约 ${lesson.estMinutes} 分钟，今天先学一部分；` : lesson.advice === "focus" ? "摸底时没做对，优先学，" : "需要的前置内容已经具备，"}${worth(lesson.kpIds)}`,
      estMinutes: l.minutes,
    });
  }
  return drafts;
}

/** 任务是否完成。复习和错题也可能在别处做完，所以没有对应练习时看还有没有可做的内容。 */
function isDone(
  t: Task,
  x: {
    sessions: Map<string, string>;
    lessonsDone: Set<string>;
    relearning: Set<string>;
    trainable: Set<string>;
    due: Set<string>;
    /** 今天已经考过一次，从模考页直接开始的也算 */
    examToday: boolean;
  },
) {
  const { lessonId, mistakeIds = [], cardIds = [] } = t.payload;
  if (t.type === "lesson") return x.lessonsDone.has(lessonId!);
  if (t.type === "relearn") return !mistakeIds.some((id) => x.relearning.has(id));
  if (t.type === "exam" && x.examToday) return true;
  if (t.sessionId) return x.sessions.get(t.sessionId) === "submitted";
  if (t.type === "mistake") return !mistakeIds.some((id) => x.trainable.has(id));
  return t.type === "review" && !cardIds.some((id) => x.due.has(id));
}

/**
 * 今天的任务。第一次打开时生成；完成后还有剩余时间就继续补充，总时长不超过设定值。
 * 只看今天，之前没完成的内容会在生成时重新参与排序，所以不会越堆越多。
 */
export async function getTodayPlan(
  userId: string,
  goalId: string,
  opts: { now?: Date; force?: boolean } = {},
) {
  const now = opts.now ?? new Date();
  const db = getDb();
  const goal = await getGoal(userId, goalId);
  const [user] = await db.select({ tz: users.timezone }).from(users).where(eq(users.id, userId));
  const date = localDate(user.tz, now);
  const phase = phaseOf(localDate(user.tz, goal.createdAt), goal.examDate, date);

  return db.transaction(async (tx) => {
    // 同时打开两个页面时，避免重复生成
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`plan:${goalId}`}, 0))`);
    const saved = await tx
      .select()
      .from(dailyTasks)
      .where(and(eq(dailyTasks.goalId, goalId), eq(dailyTasks.date, date)))
      .orderBy(asc(dailyTasks.sort));
    const rest = !goal.spec.studyDays.includes(weekday(date)) && !saved.length && !opts.force;
    const over = !!goal.examDate && goal.examDate <= date;
    const data = await collect(userId, goal, date, now, tx);
    // 图谱改动后课程可能已经不存在
    const placedAt = data.outcome?.submittedAt;
    const existing = saved.filter((t) => {
      const lesson = data.lessons.find((l) => l.id === t.payload.lessonId);
      if (t.type === "lesson" && !lesson) return false;
      // 摸底之前排的、还没开始的任务，按摸底结果重新排
      return !placedAt || t.createdAt > placedAt || !!t.sessionId || !!lesson?.completedAt;
    });
    const stale = saved.filter((t) => !existing.includes(t)).map((t) => t.id);
    if (stale.length) await tx.delete(dailyTasks).where(inArray(dailyTasks.id, stale));

    const used = existing.reduce((s, t) => s + t.estMinutes, 0);
    let left = goal.dailyMinutes - used;
    let added: Task[] = [];
    const open = goal.status === "active" && !rest && !over;
    const exam = open ? await planExam(goal, phase, date, user.tz, data.mastery, tx) : null;
    // 考试只在一天开始时安排，不会在做了一半任务之后插进来
    const examDraft = existing.length ? null : (exam?.draft ?? null);
    if (examDraft) left -= examDraft.estMinutes;
    if (open && (examDraft || left >= MIN_FILL)) {
      const ids = (key: "cardIds" | "mistakeIds" | "kpIds") =>
        new Set(existing.flatMap((t) => t.payload[key] ?? []));
      const [cards, wrong, kps] = [ids("cardIds"), ids("mistakeIds"), ids("kpIds")];
      const planned = new Set(
        existing.flatMap((t) => (t.type === "lesson" ? [t.payload.lessonId] : [])),
      );
      const input: PlanInput = {
        minutes: Math.max(0, left),
        phase,
        reviews: data.due
          .filter((c) => !cards.has(c.id))
          .slice(0, 20)
          .map((c) => ({ id: c.id, minutes: REVIEW_MINUTES, retrievability: c.retrievability })),
        mistakes: data.mistakes
          .filter((m) => m.available && !wrong.has(m.id))
          .map((m) => ({
            id: m.id,
            minutes: m.minutes,
            priority: data.priority.get(m.kpId) ?? 0,
          })),
        points: data.practice
          .filter((id) => !kps.has(id))
          .map((id) => ({ id, minutes: PRACTICE_MINUTES })),
        lessons: data.openLessons
          .filter((l) => !planned.has(l.id))
          .map((l) => ({
            id: l.id,
            minutes: l.estMinutes,
            priority:
              l.kpIds.reduce((s, id) => s + (data.priority.get(id) ?? 0), 0) *
              (l.advice === "focus" ? FOCUS_BOOST : 1),
          })),
      };
      const drafts = [
        ...(examDraft ? [examDraft] : []),
        ...(left >= MIN_FILL ? describe(goal, data, planDay(input)) : []),
      ];
      if (drafts.length) {
        const last = existing.at(-1)?.sort ?? -1;
        added = await tx
          .insert(dailyTasks)
          .values(drafts.map((d, i) => ({ userId, goalId, date, ...d, sort: last + 1 + i })))
          .returning();
      }
    }

    const tasks = [...existing, ...added];
    const sessionIds = tasks.flatMap((t) => t.sessionId ?? []);
    const sessions = sessionIds.length
      ? await tx
          .select({ id: practiceSessions.id, status: practiceSessions.status })
          .from(practiceSessions)
          .where(inArray(practiceSessions.id, sessionIds))
      : [];
    const stages = (relearn: boolean) =>
      new Set(
        data.mistakes
          .filter((m) => m.available && (m.stage === "relearn") === relearn)
          .map((m) => m.id),
      );
    const facts = {
      sessions: new Map(sessions.map((s) => [s.id, s.status])),
      lessonsDone: new Set(data.lessons.filter((l) => l.completedAt).map((l) => l.id)),
      relearning: stages(true),
      trainable: stages(false),
      due: new Set(data.due.map((c) => c.id)),
      examToday: await examinedOn(goal.id, user.tz, date, tx),
    };

    const due = goal.examDate ?? goal.spec.deadline ?? null;
    const weightOf = (l: { kpIds: string[] }) =>
      l.kpIds.reduce((s, id) => s + (data.points.get(id)?.weight ?? 0), 0);
    return {
      goalId,
      title: goal.title,
      date,
      examDate: goal.examDate,
      phase: goal.examDate ? PHASES[phase].label : null,
      dailyMinutes: goal.dailyMinutes,
      rest,
      over,
      needBlueprint: exam?.needBlueprint ?? false,
      /** 刚开始学、还没摸底，提醒先测一下 */
      suggestPlacement:
        !over && !data.outcome && !data.mastery.size && data.lessons.every((l) => !l.completedAt),
      tasks: tasks.map((t) => ({
        id: t.id,
        type: t.type,
        title: t.title,
        reason: t.reason,
        estMinutes: t.estMinutes,
        started: !!t.sessionId,
        done: isDone(t, facts),
      })),
      deadline: due,
      targetScore: goal.targetScore,
      feasibility:
        due && due > date
          ? feasibility({
              today: date,
              exam: due,
              targetRate:
                goal.targetScore && goal.spec.totalScore
                  ? goal.targetScore / goal.spec.totalScore
                  : null,
              studyDays: goal.spec.studyDays,
              dailyMinutes: goal.dailyMinutes,
              lessons: data.lessons
                .filter((l) => !l.completedAt && l.advice !== "skip")
                .map((l) => ({ minutes: l.estMinutes, weight: weightOf(l) })),
              doneWeight: data.lessons
                .filter((l) => l.completedAt || l.advice === "skip")
                .reduce((s, l) => s + weightOf(l), 0),
            })
          : null,
    };
  });
}

async function examinedOn(goalId: string, tz: string, date: string, tx: Tx) {
  const [row] = await tx
    .select({ at: practiceSessions.submittedAt })
    .from(practiceSessions)
    .where(
      and(
        eq(practiceSessions.goalId, goalId),
        eq(practiceSessions.mode, "exam"),
        isNotNull(practiceSessions.submittedAt),
      ),
    )
    .orderBy(desc(practiceSessions.submittedAt))
    .limit(1);
  return !!row?.at && localDate(tz, row.at) === date;
}

export type TodayPlan = Awaited<ReturnType<typeof getTodayPlan>>;

/** 重新安排今天还没开始的任务。 */
export async function replan(userId: string, goalId: string) {
  const plan = await getTodayPlan(userId, goalId, { force: true });
  const idle = plan.tasks.filter((t) => !t.done && !t.started).map((t) => t.id);
  if (idle.length) {
    // 读取之后刚好被开始的任务不能删
    await getDb()
      .delete(dailyTasks)
      .where(and(inArray(dailyTasks.id, idle), isNull(dailyTasks.sessionId)));
  }
  await getTodayPlan(userId, goalId, { force: true });
}

function startSession(userId: string, t: Task) {
  if (t.type === "review") return startReview(userId, t.goalId, t.payload.cardIds);
  if (t.type === "mistake") return startTraining(userId, t.payload.mistakeIds!);
  if (t.type === "stage") return startStageQuiz(userId, t.goalId, t.payload.kpIds!);
  if (t.type === "exam") return createExam(userId, t.payload.blueprintId!);
  return startPractice(userId, {
    goalId: t.goalId,
    kpIds: t.payload.kpIds!,
    count: PRACTICE_QUESTIONS,
    difficulty: 3,
    types: [],
  });
}

/** 开始一条任务，返回要打开的页面。url 为 null 表示内容已经做完，任务已移除。 */
export async function startTask(userId: string, id: string): Promise<{ url: string | null }> {
  const db = getDb();
  const [t] = await db
    .select()
    .from(dailyTasks)
    .where(and(eq(dailyTasks.id, id), eq(dailyTasks.userId, userId)));
  if (!t) throw notFound("任务");
  if (t.type === "lesson") return { url: `/lessons/${t.payload.lessonId}` };
  if (t.type === "relearn") {
    return { url: `/mistakes?goalId=${t.goalId}&status=training` };
  }
  const page = t.type === "exam" ? "exams" : "practice";
  if (t.sessionId) return { url: `/${page}/${t.sessionId}` };
  if (t.date !== (await todayOf(userId))) throw new AppError("这是之前的任务，请刷新首页");
  let session;
  try {
    session = await startSession(userId, t);
  } catch (e) {
    // 复习或错题在别处已经做完，没有可练的了：移除这条任务
    const optional = t.type === "review" || t.type === "mistake";
    if (!(e instanceof AppError) || !optional) throw e;
    await db.delete(dailyTasks).where(eq(dailyTasks.id, id));
    return { url: null };
  }
  await db.update(dailyTasks).set({ sessionId: session.id }).where(eq(dailyTasks.id, id));
  return { url: `/${page}/${session.id}` };
}

/** 连续学习天数：当天有作答或学完一课就算。 */
export async function studyStreak(userId: string, now = new Date()): Promise<number> {
  const db = getDb();
  const [user] = await db.select({ tz: users.timezone }).from(users).where(eq(users.id, userId));
  const since = new Date(now.getTime() - 400 * 86_400_000);
  const day = (col: typeof attempts.submittedAt | typeof lessons.completedAt) =>
    sql<string>`distinct to_char(${col} at time zone ${user.tz}, 'YYYY-MM-DD')`;
  const [a, b] = await Promise.all([
    db
      .select({ d: day(attempts.submittedAt) })
      .from(attempts)
      .where(and(eq(attempts.userId, userId), gte(attempts.submittedAt, since))),
    db
      .select({ d: day(lessons.completedAt) })
      .from(lessons)
      .where(
        and(
          eq(lessons.userId, userId),
          isNotNull(lessons.completedAt),
          gte(lessons.completedAt, since),
        ),
      ),
  ]);
  return streak(new Set([...a, ...b].map((r) => r.d)), localDate(user.tz, now));
}
