import { budgetInput, setBudgets } from "@/features/llm-settings/service";
import { api } from "@/lib/api";

export const PUT = api(budgetInput, ({ userId, body }) => setBudgets(userId, body), {
  admin: true,
});
