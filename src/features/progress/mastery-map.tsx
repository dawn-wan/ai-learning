import type { ComponentProps } from "react";
import Link from "next/link";
import { Card, cn } from "@/components/ui";
import { KP_STATUS, type KpStatus } from "@/core/mastery";
import type { KpMastery } from "./queries";

const STYLE: Record<KpStatus, string> = {
  unknown: "border-line text-muted",
  weak: "border-transparent bg-bad-soft text-bad",
  due: "border-transparent bg-warn-soft text-warn",
  learning: "border-transparent bg-accent-soft text-accent",
  mastered: "border-transparent bg-good-soft text-good",
};
const ORDER: KpStatus[] = ["mastered", "learning", "due", "weak", "unknown"];

function Point({ href, ...props }: { href?: string } & Omit<ComponentProps<"a">, "href">) {
  return href ? <Link href={href} {...props} /> : <span {...props} />;
}

/** 知识点掌握图。点击知识点进入专项练习。 */
export function MasteryMap({
  goalId,
  modules,
  mastery,
  readOnly,
}: {
  readOnly?: boolean;
  goalId: string;
  modules: { id: string; name: string; points: { id: string; name: string }[] }[];
  mastery: Map<string, KpMastery>;
}) {
  const statusOf = (id: string) => mastery.get(id)?.status ?? "unknown";
  const all = modules.flatMap((m) => m.points);
  return (
    <Card>
      <h2 className="font-semibold">知识点掌握情况</h2>
      <ul className="mt-2 mb-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
        {ORDER.map((s) => (
          <li key={s}>
            {KP_STATUS[s]} {all.filter((p) => statusOf(p.id) === s).length}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-4">
        {modules.map((m) => (
          <div key={m.id}>
            <h3 className="mb-2 text-sm text-muted">{m.name}</h3>
            <ul className="flex flex-wrap gap-2">
              {m.points.map((p) => {
                const s = statusOf(p.id);
                const state = mastery.get(p.id);
                return (
                  <li key={p.id}>
                    <Point
                      href={readOnly ? undefined : `/goals/${goalId}/practice?kp=${p.id}`}
                      title={
                        state
                          ? `掌握度 ${Math.round(state.mastery * 100)}%，作答 ${state.attemptCount} 次`
                          : "还没有作答"
                      }
                      className={cn("block rounded-lg border px-3 py-1.5 text-sm", STYLE[s])}
                    >
                      {p.name}
                      <span className="ml-2 text-xs opacity-80">{KP_STATUS[s]}</span>
                    </Point>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </Card>
  );
}
