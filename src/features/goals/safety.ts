import { AppError } from "@/lib/errors";
import { runTask } from "@/llm/gateway";
import { goalReview, HELP_TEXT, materialReview } from "@/llm/tasks/safety";
import { describeSpec, type GoalSpec } from "./spec";

/**
 * 检查目标能不能学、够不够具体。危险的直接抛错；敏感但正当的返回限定范围。
 * 检查失败（例如模型不可用）时会抛错，不会跳过。
 */
export async function reviewGoal(userId: string, goal: string) {
  const r = await runTask(userId, goalReview, { goal });
  if (r.verdict === "crisis") throw new AppError(HELP_TEXT, 422, "crisis");
  if (r.verdict === "refuse") {
    throw new AppError(
      `不能为这个目标生成学习内容。${r.reason} 如果你想学的是相关的原理、防护或法律知识，可以换一种说法。`,
      422,
      "goal_refused",
    );
  }
  return {
    limits: r.verdict === "limited" ? r.limits : "",
    /** 太空泛时给出的具体方向，否则为空 */
    suggestions: r.vague ? r.suggestions : [],
  };
}

/** 检查填好的目标卡片，返回限定范围。 */
export async function reviewSpec(userId: string, spec: GoalSpec): Promise<string> {
  const { limits, suggestions } = await reviewGoal(userId, describeSpec(spec));
  if (suggestions.length) {
    throw new AppError(
      `目标太宽泛，没法拆出要学的内容。请把目标名称和科目写具体，例如：${suggestions.join("、")}`,
      422,
      "goal_vague",
    );
  }
  return limits;
}

const SAMPLES = 6;
const SAMPLE_SIZE = 1200;

/** 从全文均匀取几段，避免只看开头。 */
export function sampleText(text: string): string {
  if (text.length <= SAMPLES * SAMPLE_SIZE) return text;
  const step = (text.length - SAMPLE_SIZE) / (SAMPLES - 1);
  return Array.from({ length: SAMPLES }, (_, i) => {
    const start = Math.floor(i * step);
    return text.slice(start, start + SAMPLE_SIZE);
  }).join("\n……\n");
}

/** 导入的资料和大纲也会变成学习内容，不检查就能绕过目标检查。 */
export async function assertSafeMaterial(userId: string, text: string) {
  const r = await runTask(userId, materialReview, { text: sampleText(text) });
  if (r.unsafe) throw new AppError(`不能使用这份资料。${r.reason}`, 422, "material_refused");
}
