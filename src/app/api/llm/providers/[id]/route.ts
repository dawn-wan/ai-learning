import { deleteProvider, providerInput, updateProvider } from "@/features/llm-settings/service";
import { api } from "@/lib/api";

type P = { id: string };

export const PUT = api<P, typeof providerInput>(
  providerInput,
  ({ userId, body, params }) => updateProvider(userId, params.id, body),
  { admin: true },
);
export const DELETE = api<P>(null, ({ userId, params }) => deleteProvider(userId, params.id), {
  admin: true,
});
