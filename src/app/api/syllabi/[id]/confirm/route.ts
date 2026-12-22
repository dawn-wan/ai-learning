import { confirmSyllabus } from "@/features/syllabus/service";
import { api } from "@/lib/api";

export const POST = api<{ id: string }>(null, ({ userId, params }) =>
  confirmSyllabus(userId, params.id),
);
