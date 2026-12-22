"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, Field, Input, Notice, Select } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";

type Point = { id: string; name: string };

export function PracticeForm({
  goalId,
  modules,
  initial,
}: {
  goalId: string;
  modules: { id: string; name: string; points: Point[] }[];
  initial: string[];
}) {
  const router = useRouter();
  const all = modules.flatMap((m) => m.points);
  const [selected, setSelected] = useState(
    new Set(all.map((p) => p.id).filter((id) => initial.includes(id))),
  );
  const [count, setCount] = useState("10");
  const [difficulty, setDifficulty] = useState("3");
  const { run, busy, error } = useAction();
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(selected);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setSelected(next);
  };
  return (
    <Card>
      <form
        className="flex flex-col gap-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await run(
            () =>
              call<{ id: string }>("/api/practice-sessions", "POST", {
                goalId,
                kpIds: [...selected],
                count: Number(count),
                difficulty: Number(difficulty),
              }),
            { refresh: false },
          );
          if (r) router.push(`/practice/${r.id}`);
        }}
      >
        {modules.map((m) => {
          const ids = m.points.map((p) => p.id);
          const on = ids.length > 0 && ids.every((id) => selected.has(id));
          return (
            <fieldset key={m.id} className="text-sm">
              <legend className="mb-2">
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) => toggle(ids, e.target.checked)}
                  />
                  {m.name}
                </label>
              </legend>
              <div className="flex flex-wrap gap-2 pl-6">
                {m.points.map((p) => (
                  <label
                    key={p.id}
                    className="flex min-h-9 items-center gap-2 rounded-lg border border-line px-3 has-checked:border-accent has-checked:bg-accent-soft"
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(p.id)}
                      onChange={(e) => toggle([p.id], e.target.checked)}
                    />
                    {p.name}
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
        <div className="grid grid-cols-2 gap-4 sm:max-w-sm">
          <Field label="题数">
            <Input
              type="number"
              min={1}
              max={30}
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          </Field>
          <Field label="难度">
            <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              {[1, 2, 3, 4, 5].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </Select>
          </Field>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        <Button type="submit" className="self-start" disabled={busy || !selected.size}>
          {selected.size ? `开始练习（已选 ${selected.size} 个知识点）` : "先选择知识点"}
        </Button>
      </form>
    </Card>
  );
}
