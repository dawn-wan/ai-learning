import { enableDemo } from "@/features/llm-settings/service";
import { api } from "@/lib/api";

export const POST = api(null, ({ userId }) => enableDemo(userId), { admin: true });
