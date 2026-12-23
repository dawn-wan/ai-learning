import { z } from "zod";
import { rangeSchema } from "@/features/analysis/stats";
import { requestSummary } from "@/features/analysis/summary";
import { api } from "@/lib/api";

const schema = z.object({ days: rangeSchema });

export const POST = api<{ id: string }, typeof schema>(
  schema,
  ({ userId, body, params }) => requestSummary(userId, params.id, body.days),
  { model: true },
);
