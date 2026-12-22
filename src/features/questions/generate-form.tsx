"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { JobProgress } from "@/components/job-progress";
import { Button, Card, Field, Input, Notice, Select } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";
import { QUESTION_TYPES } from "./types";

export function GenerateForm({
  goalId,
  modules,
  activeJobId,
}: {
  goalId: string;
  modules: { name: string; points: { id: string; name: string }[] }[];
  activeJobId: string | null;
}) {
  const router = useRouter();
  const [jobId, setJobId] = useState(activeJobId);
  const [form, setForm] = useState({
    kpId: modules[0]?.points[0]?.id ?? "",
    type: "single",
    difficulty: "3",
    count: "5",
  });
  const { run, busy, error } = useAction();
  const bind = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });
  if (jobId) {
    return (
      <JobProgress
        jobId={jobId}
        label="出题"
        onDone={() => {
          setJobId(null);
          router.refresh();
        }}
      />
    );
  }
  return (
    <Card>
      <form
        className="grid items-end gap-4 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await run(
            () =>
              call<{ jobId: string }>(`/api/goals/${goalId}/questions`, "POST", {
                ...form,
                difficulty: Number(form.difficulty),
                count: Number(form.count),
              }),
            { refresh: false },
          );
          if (r) setJobId(r.jobId);
        }}
      >
        <Field label="知识点">
          <Select {...bind("kpId")}>
            {modules.map((m) => (
              <optgroup key={m.name} label={m.name}>
                {m.points.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field label="题型">
          <Select {...bind("type")}>
            {Object.entries(QUESTION_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="难度">
          <Select {...bind("difficulty")}>
            {[1, 2, 3, 4, 5].map((d) => (
              <option key={d}>{d}</option>
            ))}
          </Select>
        </Field>
        <Field label="数量">
          <Input type="number" min={1} max={20} {...bind("count")} />
        </Field>
        <Button type="submit" disabled={busy}>
          出题
        </Button>
      </form>
      {error && (
        <div className="mt-4">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}
    </Card>
  );
}
