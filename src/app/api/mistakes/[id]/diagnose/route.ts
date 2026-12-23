import { getMistake } from "@/features/mistakes/service";
import { requestDiagnosis } from "@/features/mistakes/sync";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(
  null,
  async ({ userId, params }) => {
    const m = await getMistake(userId, params.id);
    return requestDiagnosis(userId, m.id);
  },
  { model: true },
);
