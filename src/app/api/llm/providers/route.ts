import { createProvider, providerInput } from "@/features/llm-settings/service";
import { api } from "@/lib/api";

export const POST = api(providerInput, ({ userId, body }) => createProvider(userId, body), {
  admin: true,
});
