import { z } from "zod";
import { setRegistration } from "@/features/auth/service";
import { api } from "@/lib/api";

export const PUT = api(
  z.object({ open: z.boolean() }),
  ({ userId, body }) => setRegistration(userId, body.open),
  { admin: true },
);
