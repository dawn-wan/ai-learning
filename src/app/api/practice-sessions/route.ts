import { practiceInput, startPractice } from "@/features/practice/service";
import { api } from "@/lib/api";

export const POST = api(practiceInput, ({ userId, body }) => startPractice(userId, body), {
  model: true,
});
