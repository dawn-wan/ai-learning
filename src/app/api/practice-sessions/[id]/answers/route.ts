// 每题只能交一次，次数已受「开始练习」的限流约束，所以不再单独计入模型接口的额度
import { answerInput, getSession, submitAnswer } from "@/features/practice/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }, typeof answerInput>(
  answerInput,
  async ({ userId, body, params }) => {
    await submitAnswer(userId, params.id, body);
    return getSession(userId, params.id);
  },
);
