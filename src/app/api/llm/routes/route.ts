import { routeInput, setRoute } from "@/features/llm-settings/service";
import { api } from "@/lib/api";

export const PUT = api(routeInput, ({ userId, body }) => setRoute(userId, body), { admin: true });
