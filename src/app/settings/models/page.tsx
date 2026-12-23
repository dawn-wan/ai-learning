import type { Metadata } from "next";
import { ModelSettings } from "@/features/llm-settings/model-settings";
import { getLlmSettings } from "@/features/llm-settings/service";
import { Badge, Card } from "@/components/ui";
import { ocrReady } from "@/ocr/models";
import { getCurrentUserId } from "@/lib/current-user";

export const metadata: Metadata = { title: "模型设置" };

export default async function ModelsPage() {
  return (
    <>
      <ModelSettings {...await getLlmSettings(await getCurrentUserId())} />
      <Card className="mt-6">
        <h2 className="mb-2 flex items-center gap-2 font-semibold">
          拍照答题
          {ocrReady() ? <Badge tone="good">已安装</Badge> : <Badge>未安装</Badge>}
        </h2>
        <p className="text-sm text-muted">
          {ocrReady()
            ? "照片在本机识别成文字，再由「整理拍照作答」任务的模型整理。只有文字会发给模型。"
            : "在项目目录运行 npm run ocr:install 下载识别模型（约 300 MB），重启后，解答题和写作题会出现「拍照作答」。"}
        </p>
      </Card>
    </>
  );
}
