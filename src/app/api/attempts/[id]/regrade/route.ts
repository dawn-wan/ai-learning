import { z } from "zod";
import { regrade } from "@/features/practice/grading";
import { api } from "@/lib/api";

const schema = z.object({ appeal: z.string().trim().max(1000).default("") });

export const POST = api<{ id: string }, typeof schema>(
  schema,
  ({ userId, body, params }) => regrade(userId, params.id, body.appeal),
  { model: true },
);
