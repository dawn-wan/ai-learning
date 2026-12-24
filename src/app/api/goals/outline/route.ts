import {
  outlineInput,
  previewGoal,
  reviseGoalOutline,
  reviseOutlineInput,
} from "@/features/goals/submit";
import { api } from "@/lib/api";

export const POST = api(
  outlineInput,
  ({ userId, body }) => previewGoal(userId, body.spec, body.accept),
  {
    model: true,
  },
);

export const PUT = api(reviseOutlineInput, ({ userId, body }) => reviseGoalOutline(userId, body), {
  model: true,
});
