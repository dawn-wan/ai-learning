import Link from "next/link";
import { refText, type MaterialRef } from "./types";

/** 标注内容参考了资料的哪一页。 */
export function Refs({ refs }: { refs?: MaterialRef[] }) {
  if (!refs?.length) return null;
  return (
    <p className="mt-3 flex flex-wrap gap-x-3 text-xs text-muted" data-testid="refs">
      出处：
      {refs.map((r) => (
        <Link
          key={`${r.materialId}:${r.page}`}
          href={`/materials/${r.materialId}${r.page ? `#p${r.page}` : ""}`}
          className="underline hover:text-accent"
        >
          {refText(r)}
        </Link>
      ))}
    </p>
  );
}
