"use client";

import { useRouter } from "next/navigation";
import { Field, Select } from "@/components/ui";
import { CAUSES } from "@/core/causes";

type Value = { goalId?: string; kpId?: string; cause?: string; status?: string };

const STATUS = { open: "待强化", training: "强化中", mastered: "已攻克" };

export function MistakeFilters({
  goals,
  points,
  value,
}: {
  goals: { id: string; name: string }[];
  points: { id: string; name: string; n: number }[];
  value: Value;
}) {
  const router = useRouter();
  const set = (patch: Value) => {
    const next = Object.entries({ ...value, ...patch }).filter(([, v]) => v);
    router.push(`/mistakes?${new URLSearchParams(next as [string, string][])}`);
  };
  const options = [
    {
      label: "目标",
      key: "goalId",
      items: goals.map((g) => [g.id, g.name]),
      // 换目标后，原来的知识点不再适用
      patch: { kpId: undefined },
    },
    { label: "知识点", key: "kpId", items: points.map((p) => [p.id, `${p.name}（${p.n}）`]) },
    { label: "错因", key: "cause", items: Object.entries(CAUSES) },
    { label: "状态", key: "status", items: Object.entries(STATUS) },
  ] as const;
  return (
    <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {options.map((o) => (
        <Field key={o.key} label={o.label}>
          <Select
            value={value[o.key] ?? ""}
            onChange={(e) => set({ ...("patch" in o ? o.patch : {}), [o.key]: e.target.value })}
          >
            <option value="">全部</option>
            {o.items.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
      ))}
    </div>
  );
}
