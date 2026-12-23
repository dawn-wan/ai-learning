import Link from "next/link";
import { Notice } from "@/components/ui";
import type { TargetGap } from "./target";

/** 预测分够不到目标分时的提醒。 */
export function TargetGapNotice({ goalId, gap }: { goalId: string; gap: TargetGap }) {
  return (
    <Notice tone="warn">
      按最近几次模考估算，大约能得 {gap.low}～{gap.high} 分，离目标 {gap.target} 分至少还差{" "}
      {gap.short} 分。
      {gap.weak.length > 0 && `最该先补：${gap.weak.map((k) => `「${k.name}」`).join("、")}。`}
      可以
      <Link href={`/analysis?goal=${goalId}`} className="mx-1 underline">
        去做专项练习
      </Link>
      ，或者
      <Link href={`/goals/${goalId}/edit`} className="mx-1 underline">
        调整每日时长或目标分
      </Link>
      。
    </Notice>
  );
}
