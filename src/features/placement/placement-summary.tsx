import Link from "next/link";
import { Badge, ButtonLink, Card } from "@/components/ui";
import type { placementSummary } from "./service";

const SHOWN = 8;
type Props = Awaited<ReturnType<typeof placementSummary>> & { goalId: string };

export function PlacementSummary({ goalId, modules, skip, focus, lessons }: Props) {
  const groups = [
    { title: `可以跳过 ${skip.length} 课`, list: skip, empty: "这次没有测出整课都会的内容。" },
    { title: `重点学 ${focus.length} 课`, list: focus, empty: "没有做错的知识点。" },
  ];
  return (
    <>
      <Card className="mb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-72">
            <h2 className="font-semibold">接下来怎么学</h2>
            <p className="mt-1 text-sm text-muted">
              共 {lessons}{" "}
              课，其余的照常学。每日任务已经按这个结果安排；跳过的课随时可以打开看，之后做错相关的题会重新排进来。
            </p>
          </div>
          <ButtonLink href="/">查看今日任务</ButtonLink>
        </div>
        <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
          {groups.map((g) => (
            <div key={g.title}>
              <h3 className="mb-1 font-medium">{g.title}</h3>
              {!g.list.length && <p className="text-muted">{g.empty}</p>}
              <ul className="leading-7">
                {g.list.slice(0, SHOWN).map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
              {g.list.length > SHOWN && (
                <Link href={`/goals/${goalId}`} className="text-accent hover:underline">
                  在目标页查看全部 {g.list.length} 课
                </Link>
              )}
            </div>
          ))}
        </div>
      </Card>
      <Card className="mb-4">
        <h2 className="font-semibold">各模块情况</h2>
        <p className="mt-1 mb-4 text-sm text-muted">
          每个知识点只测了一题，只是初步判断，之后会随着练习修正。中等以上难度做对的，它的前置知识也算会。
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
                  <p className="mt-1 text-muted">还有 {m.total - tested} 个知识点没有直接测</p>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </>
  );
}
