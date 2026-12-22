import { matchAnswer } from "@/core/answer-match";
import { runTask } from "@/llm/gateway";
import { answerEquivalence } from "@/llm/tasks/question";

export type MatchMethod = "code" | "model";

/** 比较一个答案：代码能确定的直接给结论，其余交给模型判断。 */
export async function answersMatch(
  userId: string,
  question: string,
  expected: string[],
  actual: string,
): Promise<{ equal: boolean; method: MatchMethod }> {
  const results = expected.map((e) => matchAnswer(e, actual));
  if (results.includes(true)) return { equal: true, method: "code" };
  if (!actual.trim() || results.every((r) => r === false)) return { equal: false, method: "code" };
  const { equivalent } = await runTask(userId, answerEquivalence, { question, expected, actual });
  return { equal: equivalent, method: "model" };
}
