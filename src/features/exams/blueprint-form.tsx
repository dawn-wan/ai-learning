"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, Field, Input, Notice, Select } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { sectionsTotal } from "@/core/exam";
import { QUESTION_TYPES, type QuestionType } from "@/features/questions/types";
import { call } from "@/lib/client";
import { formatScores, parseScores } from "./scores";

type Section = {
  id: number;
  name: string;
  type: QuestionType;
  count: string;
  scores: string;
  from: number;
  to: number;
};

const LEVELS = [1, 2, 3, 4, 5];

/** 核对和修改考试蓝图。 */
export function BlueprintForm({
  id,
  goalId,
  initial,
  fullScore,
}: {
  id: string;
  goalId: string;
  initial: {
    name: string;
    durationMin: number;
    confirmed: boolean;
    sections: { name: string; type: QuestionType; scores: number[]; from: number; to: number }[];
  };
  /** 目标里填写的满分 */
  fullScore: number | null;
}) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  const [name, setName] = useState(initial.name);
  const [duration, setDuration] = useState(String(initial.durationMin));
  const [nextId, setNextId] = useState(initial.sections.length);
  const [sections, setSections] = useState<Section[]>(
    initial.sections.map((s, i) => ({
      ...s,
      id: i,
      count: String(s.scores.length),
      scores: formatScores(s.scores),
    })),
  );
  const url = `/api/exams/blueprints/${id}`;
  const back = `/exams?goal=${goalId}`;
  const parsed = sections.map((s) => parseScores(s.count, s.scores));
  const problem = parsed.find((p) => typeof p === "string") as string | undefined;
  const lists = parsed.map((p) => (typeof p === "string" ? [] : p));
  const total = sectionsTotal(
    lists.map((scores) => ({ name: "", type: "single", scores, from: 1, to: 1 })),
  );
  const count = lists.reduce((s, x) => s + x.length, 0);
  const set = (sid: number, change: Partial<Section>) =>
    setSections((list) => list.map((s) => (s.id === sid ? { ...s, ...change } : s)));

  const save = async (confirmed: boolean) => {
    const ok = await run(
      () =>
        call(url, "PUT", {
          name,
          durationMin: Number(duration),
          confirmed,
          sections: sections.map(({ name, type, from, to }, i) => ({
            ...{ name, type, from, to },
            scores: lists[i],
          })),
        }),
      { refresh: false },
    );
    if (ok) {
      router.push(back);
      router.refresh();
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save(true);
      }}
    >
      <Card className="grid gap-4 sm:grid-cols-[1fr_10rem]">
        <Field label="蓝图名称">
          <Input value={name} required maxLength={80} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="考试时长（分钟）">
          <Input
            type="number"
            min={5}
            max={300}
            required
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
        </Field>
      </Card>
      {sections.map((s, i) => (
        <Card key={s.id} role="group" aria-label={`第 ${i + 1} 部分`}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-semibold">第 {i + 1} 部分</h2>
            <Button
              variant="ghost"
              disabled={sections.length === 1}
              onClick={() => setSections((list) => list.filter((x) => x.id !== s.id))}
            >
              删除
            </Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="名称">
              <Input
                value={s.name}
                required
                maxLength={40}
                onChange={(e) => set(s.id, { name: e.target.value })}
              />
            </Field>
            <Field label="题型">
              <Select
                value={s.type}
                onChange={(e) => set(s.id, { type: e.target.value as QuestionType })}
              >
                {Object.entries(QUESTION_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="题数">
              <Input
                type="number"
                min={1}
                max={60}
                required
                value={s.count}
                onChange={(e) => set(s.id, { count: e.target.value })}
              />
            </Field>
            <Field
              label="每题分值"
              hint={`每题相同填一个数；不同就逐题写，例如 13,15,17。这部分共 ${lists[i].reduce((a, b) => a + b, 0)} 分`}
              error={typeof parsed[i] === "string" ? (parsed[i] as string) : undefined}
            >
              <Input
                value={s.scores}
                required
                onChange={(e) => set(s.id, { scores: e.target.value })}
              />
            </Field>
            <Field label="最容易的题" hint="难度 1～5">
              <Select value={s.from} onChange={(e) => set(s.id, { from: Number(e.target.value) })}>
                {LEVELS.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </Select>
            </Field>
            <Field label="最难的题" hint="题目从易到难排列">
              <Select value={s.to} onChange={(e) => set(s.id, { to: Number(e.target.value) })}>
                {LEVELS.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </Select>
            </Field>
          </div>
        </Card>
      ))}
      <Button
        variant="secondary"
        className="self-start"
        disabled={sections.length >= 10}
        onClick={() => {
          setSections((list) => [
            ...list,
            { id: nextId, name: "", type: "single", count: "5", scores: "5", from: 2, to: 4 },
          ]);
          setNextId(nextId + 1);
        }}
      >
        添加一个部分
      </Button>
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm">
          共 <strong data-testid="total-count">{count}</strong> 题，满分{" "}
          <strong data-testid="total-score">{total}</strong> 分
          {fullScore !== null && total !== fullScore && (
            <span className="ml-2 text-warn">和目标满分 {fullScore} 不同</span>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              if (!confirm("删除后不能用它组卷，已经考过的记录会保留。确定删除？")) return;
              const ok = await run(() => call(url, "DELETE"), { refresh: false });
              if (ok) {
                router.push(back);
                router.refresh();
              }
            }}
          >
            删除蓝图
          </Button>
          <Button variant="secondary" disabled={busy || !!problem} onClick={() => save(false)}>
            先保存，以后再核对
          </Button>
          <Button type="submit" disabled={busy || !!problem}>
            {initial.confirmed ? "保存" : "已核对，可以使用"}
          </Button>
        </div>
      </Card>
      {error && <Notice tone="bad">{error}</Notice>}
    </form>
  );
}
