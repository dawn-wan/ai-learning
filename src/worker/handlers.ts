import { AppError } from "@/lib/errors";
import type { JobHandlers } from "./types";

export const handlers: JobHandlers = {
  async demo({ input, report }) {
    for (let i = 1; i <= input.steps; i++) {
      await new Promise((r) => setTimeout(r, input.delayMs));
      if (i === input.failAt) throw new AppError(`第 ${i} 步按要求失败`);
      await report(i / input.steps, `第 ${i} / ${input.steps} 步`);
    }
    return { steps: input.steps };
  },
};
