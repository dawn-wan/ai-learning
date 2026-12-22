import { z } from "zod";
import { movePoint } from "@/features/syllabus/service";
import { api } from "@/lib/api";

const schema = z.object({ direction: z.enum(["up", "down"]) });

export const POST = api<{ id: string }, typeof schema>(schema, ({ userId, body, params }) =>
  movePoint(userId, params.id, body.direction),
);
