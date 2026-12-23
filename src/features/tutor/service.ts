import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { CAUSES } from "@/core/causes";
import { getDb } from "@/db";
import {
  attempts,
  gradings,
  mistakes,
  practiceSessions,
  questionKps,
  questions,
  tutorMessages,
  tutorThreads,
} from "@/db/schema";
import { findAsk } from "@/features/asks/service";
import { assertNoExam } from "@/features/exams/guard";
import { getGoal } from "@/features/goals/service";
import { describeSpec } from "@/features/goals/spec";
import { BLOCK_TYPES, type BlockContent, type LessonBlock } from "@/features/lessons/blocks";
import { getLesson } from "@/features/lessons/service";
import { findExcerpts } from "@/features/materials/service";
import { isWrong, pointsOfQuestion, studentAnswerText } from "@/features/mistakes/sync";
import { nextHint, studentAnswer } from "@/features/practice/service";
import { loadMastery } from "@/features/progress/queries";
import { KP_STATUS } from "@/core/mastery";
import { answerText } from "@/features/questions/rules";
import { QUESTION_TYPES } from "@/features/questions/types";
import { AppError, notFound } from "@/lib/errors";
import { streamChat } from "@/llm/gateway";
import { tutorChat, type TutorInput } from "@/llm/tasks/tutor";

export const tutorContext = z.union([
  z.object({ lessonId: z.uuid() }),
  z.object({ sessionId: z.uuid(), questionId: z.uuid() }),
  z.object({ askId: z.uuid() }),
]);
export type TutorContext = z.infer<typeof tutorContext>;

export const askInput = z.object({
  context: tutorContext,
  text: z.string().trim().min(1, "请输入问题").max(2000, "问题太长，请控制在 2000 字以内"),
  /** 正在问的那一段：课程的内容块，或解答的第几步 */
  blockId: z.string().optional(),
  /** 还没提交的作答 */
  draft: studentAnswer.nullish(),
});

/** 带给模型的历史消息条数 */
const HISTORY = 12;
const LESSON_LIMIT = 12_000;

const blockText = (b: BlockContent & Pick<LessonBlock, "type">) =>
  [`【${BLOCK_TYPES[b.type]}】${b.title}`, b.content, ...b.steps.map((s, i) => `${i + 1}. ${s}`)]
    .join("\n")
    .trim();

async function loadSessionQuestion(userId: string, sessionId: string, questionId: string) {
  const db = getDb();
  const [session] = await db
    .select()
    .from(practiceSessions)
    .where(and(eq(practiceSessions.id, sessionId), eq(practiceSessions.userId, userId)));
  if (!session?.items.some((i) => i.questionId === questionId)) throw notFound("题目");
  if (session.status !== "submitted" && ["exam", "placement"].includes(session.mode)) {
    throw new AppError("测试中不能使用答疑，结束后再来问", 409);
  }
  const [question] = await db.select().from(questions).where(eq(questions.id, questionId));
  const [attempt] = await db
    .select()
    .from(attempts)
    .where(and(eq(attempts.sessionId, sessionId), eq(attempts.questionId, questionId)));
  return { session, question, attempt, open: !attempt && session.status === "active" };
}

async function findThread(userId: string, c: TutorContext) {
  const [row] = await getDb()
    .select()
    .from(tutorThreads)
    .where(
      and(
        eq(tutorThreads.userId, userId),
        "lessonId" in c
          ? eq(tutorThreads.lessonId, c.lessonId)
          : "askId" in c
            ? eq(tutorThreads.askId, c.askId)
            : and(
                eq(tutorThreads.sessionId, c.sessionId),
                eq(tutorThreads.questionId, c.questionId),
              ),
      ),
    );
  return row;
}

/** 打开答疑：历史消息，以及可以做的后续操作。 */
export async function getTutor(userId: string, c: TutorContext) {
  await assertNoExam(userId);
  const thread = await findThread(userId, c);
  const messages = thread
    ? await getDb()
        .select({ id: tutorMessages.id, role: tutorMessages.role, content: tutorMessages.content })
        .from(tutorMessages)
        .where(eq(tutorMessages.threadId, thread.id))
        .orderBy(asc(tutorMessages.createdAt))
    : [];
  if ("lessonId" in c) {
    const lesson = await getLesson(userId, c.lessonId);
    return {
      messages,
      open: false,
      canAddMistake: false,
      drill: {
        goalId: lesson.goalId,
        kpIds: lesson.kps.map((k) => k.id),
        difficulty: 2,
        types: [] as string[],
      },
    };
  }
  if ("askId" in c) {
    await loadAsk(userId, c.askId);
    return { messages, open: false, canAddMistake: false, drill: null };
  }
  const { session, question, attempt, open } = await loadSessionQuestion(
    userId,
    c.sessionId,
    c.questionId,
  );
  const [saved] = await getDb()
    .select({ id: mistakes.id })
    .from(mistakes)
    .where(and(eq(mistakes.goalId, session.goalId), eq(mistakes.questionId, question.id)));
  const [primary] = await getDb()
    .select({ kpId: questionKps.kpId })
    .from(questionKps)
    .where(and(eq(questionKps.questionId, question.id), eq(questionKps.isPrimary, true)));
  return {
    messages,
    open,
    canAddMistake: attempt?.status === "graded" && !attempt.voided && !saved,
    // 还没提交时不提供，先把眼前这道做完
    drill:
      open || !primary
        ? null
        : {
            goalId: session.goalId,
            kpIds: [primary.kpId],
            difficulty: question.difficulty,
            types: [question.type as string],
          },
  };
}
export type TutorState = Awaited<ReturnType<typeof getTutor>>;

/** 用户录入的题：解答完成、并且确实是学习问题，才能追问。 */
async function loadAsk(userId: string, id: string) {
  const { text, explanation } = await findAsk(userId, id);
  if (!explanation) throw new AppError("解答完成后才能追问", 409);
  if (explanation.reject) throw new AppError("这里只解答学习问题", 409);
  return { text, explanation };
}

async function loadInput(userId: string, input: z.infer<typeof askInput>) {
  const { context: c } = input;
  if ("lessonId" in c) {
    const lesson = await getLesson(userId, c.lessonId);
    if (lesson.status !== "ready") throw new AppError("课程还没有生成");
    const block = lesson.blocks.find((b) => b.id === input.blockId);
    return {
      goalId: lesson.goalId,
      open: false,
      kps: lesson.kps,
      focus: block ? blockText(block) : "",
      question: null,
      lesson: {
        title: lesson.title,
        content: lesson.blocks.map(blockText).join("\n\n").slice(0, LESSON_LIMIT),
      },
    };
  }
  if ("askId" in c) {
    const { text, explanation: x } = await loadAsk(userId, c.askId);
    const steps = x.steps.map((s, i) => `第 ${i + 1} 步 ${s.title}：${s.content}`);
    return {
      goalId: null,
      open: false,
      kps: x.points.map((name) => ({ id: "", name })),
      focus: steps[Number(input.blockId ?? NaN)] ?? "",
      lesson: null,
      question: {
        open: false,
        type: "学生自己录入的题",
        stem: text,
        options: [],
        answer: x.answer,
        steps: [x.approach, ...steps, x.problem && `题目的问题：${x.problem}`].filter(Boolean),
        studentAnswer: "（没有单独提交；写了的话在题干里）",
        grading: [],
        analysis: x.feedback,
      },
    };
  }
  const { session, question, attempt, open } = await loadSessionQuestion(
    userId,
    c.sessionId,
    c.questionId,
  );
  const [grading] = attempt
    ? await getDb()
        .select()
        .from(gradings)
        .where(eq(gradings.attemptId, attempt.id))
        .orderBy(desc(gradings.createdAt))
        .limit(1)
    : [];
  const [mistake] = attempt
    ? await getDb().select().from(mistakes).where(eq(mistakes.attemptId, attempt.id))
    : [];
  const written = attempt?.answer ?? (open ? input.draft : null);
  return {
    goalId: session.goalId,
    open,
    kps: await pointsOfQuestion(question.id),
    focus: "",
    lesson: null,
    question: {
      open,
      type: QUESTION_TYPES[question.type],
      stem: question.stem,
      options: question.options.map((o) => `${o.key}. ${o.text}`),
      answer: answerText(question.answer),
      steps: question.steps,
      studentAnswer: written ? studentAnswerText(written, question) : "",
      grading: grading
        ? [
            `得分 ${grading.score} / ${attempt!.maxScore}`,
            ...grading.items.map((g) => `${g.point}：${g.score} / ${g.maxScore}。${g.reason}`),
          ]
        : [],
      analysis: mistake?.analysis
        ? `${mistake.cause ? CAUSES[mistake.cause] : ""} ${mistake.analysis}`.trim()
        : "",
    },
  };
}

async function save(
  userId: string,
  goalId: string | null,
  c: TutorContext,
  question: { text: string; at: Date },
  answer: string,
) {
  const db = getDb();
  await db
    .insert(tutorThreads)
    .values({ userId, goalId, ...c })
    .onConflictDoNothing();
  const thread = await findThread(userId, c);
  await db.insert(tutorMessages).values([
    {
      userId,
      threadId: thread.id,
      role: "user",
      content: question.text,
      createdAt: question.at,
    },
    { userId, threadId: thread.id, role: "assistant", content: answer },
  ]);
}

/**
 * 提问，逐段返回回答。开始回答后才保存和计提示；
 * 中途断开也会保存已经收到的部分。
 */
export async function ask(
  userId: string,
  input: z.infer<typeof askInput>,
  signal?: AbortSignal,
): Promise<AsyncGenerator<string, void>> {
  await assertNoExam(userId);
  const at = new Date();
  const { goalId, kps, open, ...rest } = await loadInput(userId, input);
  const [goal, mastery, thread] = await Promise.all([
    goalId ? getGoal(userId, goalId) : null,
    goalId ? loadMastery(goalId) : null,
    findThread(userId, input.context),
  ]);
  const history = thread
    ? await getDb()
        .select({ role: tutorMessages.role, content: tutorMessages.content })
        .from(tutorMessages)
        .where(eq(tutorMessages.threadId, thread.id))
        .orderBy(desc(tutorMessages.createdAt))
        .limit(HISTORY)
    : [];
  const excerpts = goal
    ? await findExcerpts(
        userId,
        goal.syllabusId,
        [input.text, ...kps.map((k) => k.name)].join("\n"),
        3,
      )
    : null;
  const data: TutorInput = {
    materials: excerpts?.list ?? [],
    ...rest,
    spec: goal ? describeSpec(goal.spec) : "（学生自己录入的题，没有对应的学习目标）",
    points: kps.map((k) => ({
      name: k.name,
      mastery: KP_STATUS[mastery?.get(k.id)?.status ?? "unknown"],
    })),
  };
  const stream = await streamChat(
    userId,
    tutorChat,
    data,
    [...history.reverse(), { role: "user", content: input.text }],
    signal,
  );
  // 没提交的题，问一次等于看一条提示
  if (open && "questionId" in input.context) {
    await nextHint(userId, input.context.sessionId, input.context.questionId);
  }
  return (async function* () {
    let text = "";
    let finished = false;
    try {
      for await (const part of stream) {
        text += part;
        yield part;
      }
      finished = true;
    } finally {
      if (text) {
        const answer = finished ? text : `${text}\n\n（回答没有完成）`;
        await save(userId, goalId, input.context, { text: input.text, at }, answer);
      }
    }
  })();
}

export const mistakeInput = z.object({ sessionId: z.uuid(), questionId: z.uuid() });

/** 把一道做过的题加入错题本，之后按错题安排强化。 */
export async function addMistake(userId: string, c: z.infer<typeof mistakeInput>) {
  const { session, question, attempt } = await loadSessionQuestion(
    userId,
    c.sessionId,
    c.questionId,
  );
  if (attempt?.status !== "graded" || attempt.voided) throw new AppError("这道题还没有批改结果");
  const [primary] = await getDb()
    .select({ kpId: questionKps.kpId })
    .from(questionKps)
    .where(and(eq(questionKps.questionId, question.id), eq(questionKps.isPrimary, true)));
  if (!primary) throw notFound("知识点");
  await getDb()
    .insert(mistakes)
    .values({
      userId,
      goalId: session.goalId,
      questionId: question.id,
      attemptId: attempt.id,
      kpId: primary.kpId,
      analysis: isWrong(attempt) ? "" : "这道题做对了，自己想再巩固。",
      manual: true,
      wrongAt: new Date(),
    })
    .onConflictDoNothing();
}
