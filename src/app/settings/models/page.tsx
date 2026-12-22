import type { Metadata } from "next";
import { ModelSettings } from "@/features/llm-settings/model-settings";
import { getLlmSettings } from "@/features/llm-settings/service";
import { getCurrentUserId } from "@/lib/current-user";

export const metadata: Metadata = { title: "模型设置" };

export default async function ModelsPage() {
  return <ModelSettings {...await getLlmSettings(await getCurrentUserId())} />;
}
