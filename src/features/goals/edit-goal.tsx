"use client";

import { useRouter } from "next/navigation";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";
import { GoalForm } from "./goal-form";
import type { GoalSpec } from "./spec";

export function EditGoal({ id, spec }: { id: string; spec: GoalSpec }) {
  const router = useRouter();
  const { run, busy, error } = useAction();
  return (
    <GoalForm
      initial={spec}
      submitLabel="保存"
      busy={busy}
      error={error}
      onSubmit={async (next) => {
        if (await run(() => call(`/api/goals/${id}`, "PUT", next))) router.push(`/goals/${id}`);
      }}
    />
  );
}
