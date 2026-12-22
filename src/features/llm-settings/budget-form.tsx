"use client";

import { useState } from "react";
import { Button, Card, Field, Input, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";

export function BudgetForm(props: { day: number | null; month: number | null }) {
  const [day, setDay] = useState(props.day?.toString() ?? "");
  const [month, setMonth] = useState(props.month?.toString() ?? "");
  const { run, busy, error } = useAction();
  return (
    <Card>
      <form
        className="flex flex-wrap items-end gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(() =>
            call("/api/llm/budget", "PUT", {
              day: day ? Number(day) : null,
              month: month ? Number(month) : null,
            }),
          );
        }}
      >
        <Field label="每日上限（元）">
          <Input
            type="number"
            min={0.01}
            step="any"
            placeholder="不限制"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </Field>
        <Field label="每月上限（元）">
          <Input
            type="number"
            min={0.01}
            step="any"
            placeholder="不限制"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </Field>
        <Button type="submit" disabled={busy}>
          保存预算
        </Button>
      </form>
      {error && <Notice tone="bad">{error}</Notice>}
    </Card>
  );
}
