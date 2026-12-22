import { z } from "zod";
import { overrideScore } from "@/features/practice/grading";
import { api } from "@/lib/api";

const schema = z.object({ score: z.number("请填写分数").min(0, "分数不能为负") });

export const PUT = api<{ id: string }, typeof schema>(schema, ({ userId, body, params }) =>
  overrideScore(userId, params.id, body.score),
);
