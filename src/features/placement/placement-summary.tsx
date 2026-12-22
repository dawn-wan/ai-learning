import { Badge, Card } from "@/components/ui";
import type { placementSummary } from "./service";

export function PlacementSummary({
  modules,
}: {
  modules: Awaited<ReturnType<typeof placementSummary>>;
}) {
  return (
    <Card className="mb-4">
      <h2 className="font-semibold">各模块情况</h2>
      <p className="mt-1 mb-4 text-sm text-muted">
        每个知识点只测了一题，只是初步判断，之后会随着练习修正。没测到的保持未知，不作推断。
      </p>
      <ul className="divide-y divide-line text-sm">
        {modules.map((m) => {
          const tested = m.right.length + m.wrong.length;
          return (
            <li key={m.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{m.name}</span>
                {!tested ? (
                  <Badge>没有测到</Badge>
                ) : (
                  <Badge tone={!m.wrong.length ? "good" : m.right.length ? "warn" : "bad"}>
                    测了 {tested} 个，会 {m.right.length} 个
                  </Badge>
                )}
              </div>
              {m.wrong.length > 0 && (
                <p className="mt-1 text-muted">需要加强：{m.wrong.join("、")}</p>
              )}
              {m.total > tested && (
                <p className="mt-1 text-muted">还有 {m.total - tested} 个知识点未知</p>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
