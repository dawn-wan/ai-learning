import { getPhoto } from "@/features/photos/service";
import { api } from "@/lib/api";

export const GET = api<{ id: string }>(null, ({ userId, params }) => getPhoto(userId, params.id));
