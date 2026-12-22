import { inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { questions } from "@/db/schema";
import type { QuestionRow } from "@/features/questions/service";
import { getSession, submitAnswer } from "@/features/practice/service";
import type { StudentAnswer } from "@/features/practice/types";

/** 测试用：按题目的标准答案构造正确或错误的作答。 */
export function answerFor(q: QuestionRow, correct: boolean): StudentAnswer {
  const { answer } = q;
  switch (answer.kind) {
    case "choice":
      return {
        kind: "choice",
        keys: correct ? answer.keys : [q.options.find((o) => !answer.keys.includes(o.key))!.key],
      };
    case "judge":
      return { kind: "judge", value: correct ? answer.value : !answer.value };
    case "fill":
      return { kind: "fill", blanks: answer.blanks.map((b) => (correct ? b[0] : "12345")) };
    case "text":
      return {
        kind: "text",
        text: correct ? q.steps.join("\n") + q.rubric.map((r) => r.point).join("\n") : "不会做",
      };
  }
}

export async function loadQuestions(sessionId: string, userId: string) {
  const s = await getSession(userId, sessionId);
  const rows = await getDb()
    .select()
    .from(questions)
    .where(
      inArray(
        questions.id,
        s.questions.map((q) => q.id),
      ),
    );
  return s.questions.map((q) => rows.find((r) => r.id === q.id)!);
}

/** 依次作答一次练习里的题，outcomes 不够长时重复最后一个。 */
export async function answerAll(
  userId: string,
  sessionId: string,
  outcomes: boolean[],
  durationMs = 60_000,
) {
  const list = await loadQuestions(sessionId, userId);
  for (const [i, q] of list.entries()) {
    await submitAnswer(userId, sessionId, {
      questionId: q.id,
      answer: answerFor(q, outcomes[i] ?? outcomes.at(-1)!),
      durationMs,
    });
  }
  return list;
}
