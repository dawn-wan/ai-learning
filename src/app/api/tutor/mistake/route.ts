import { addMistake, mistakeInput } from "@/features/tutor/service";
import { api } from "@/lib/api";

export const POST = api(mistakeInput, ({ userId, body }) => addMistake(userId, body));
