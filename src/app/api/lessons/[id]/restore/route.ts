import { z } from "zod";
import { restoreBlock } from "@/features/lessons/service";
import { api } from "@/lib/api";

const schema = z.object({ blockId: z.string() });

export const POST = api<{ id: string }, typeof schema>(schema, ({ userId, body, params }) =>
  restoreBlock(userId, params.id, body.blockId),
);
