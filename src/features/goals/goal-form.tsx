"use client";

import { useState } from "react";
import { Button, Card, Field, Input, Loading, Notice, Select, Textarea } from "@/components/ui";
import type { GapWarning } from "./submit";
import { DETAIL_LEVELS, GAOKAO_VARIANTS, GOAL_TYPES, goalSpecSchema, type GoalSpec } from "./spec";

/** 超过这个时长不建议，也很难坚持 */
const MAX_DAILY = 480;
const DAYS = ["一", "二", "三", "四", "五", "六", "日"];

/** 可编辑的目标卡片，新建和修改共用。 */
export function GoalForm({
  initial,
  submitLabel,
  busy,
  busyLabel = "正在保存目标",
  error,
  warning,
  onSubmit,
}: {
  initial: GoalSpec;
  submitLabel: string;
  busy: boolean;
  busyLabel?: string;
  error: string;
  /** 按现在的安排到不了目标 */
  warning?: GapWarning;
  /** accept：看过提醒，继续生成大纲 */
  onSubmit: (spec: GoalSpec, accept: boolean) => void;
}) {
  const [spec, setSpec] = useState<GoalSpec>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (patch: Partial<GoalSpec>) => setSpec({ ...spec, ...patch });
  const text = (key: "title" | "subject" | "currentLevel" | "notes") => ({
    value: spec[key],
    onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value }),
  });
  const optional = (key: "examName" | "examVariant" | "examDate" | "deadline") => ({
    value: spec[key] ?? "",
    onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value || null }),
  });
  const number = (key: "targetScore" | "totalScore") => ({
    type: "number",
    min: 0,
    step: "any",
    value: spec[key] ?? "",
    onChange: (e: { target: { value: string } }) =>
      set({ [key]: e.target.value ? Number(e.target.value) : null }),
  });

  function submit(patch: Partial<GoalSpec> = {}, accept = false) {
    if (busy) return;
    set(patch);
    const parsed = goalSpecSchema.safeParse({ ...spec, ...patch });
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    onSubmit(parsed.data, accept);
  }

  const need = warning?.dailyNeeded;
  const longer = need && need <= MAX_DAILY ? need : null;

  return (
    <Card>
      <form
        noValidate
        className="grid gap-5 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="目标名称" error={errors.title}>
          <Input {...text("title")} />
        </Field>
        <Field label="类型">
          <Select
            value={spec.type}
            onChange={(e) => set({ type: e.target.value as GoalSpec["type"] })}
          >
            {Object.entries(GOAL_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="科目" error={errors.subject}>
          <Input {...text("subject")} />
        </Field>
        {spec.type === "exam" && (
          <>
            <Field label="考试名称" error={errors.examName}>
              <Input {...optional("examName")} />
            </Field>
            <Field label="卷别或级别" error={errors.examVariant} hint="没有就不填">
              <Input list="exam-variants" {...optional("examVariant")} />
            </Field>
            <datalist id="exam-variants">
              {GAOKAO_VARIANTS.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
            <Field label="考试日期" error={errors.examDate}>
              <Input type="date" {...optional("examDate")} />
            </Field>
            <Field label="目标分" error={errors.targetScore}>
              <Input {...number("targetScore")} />
            </Field>
            <Field label="满分" error={errors.totalScore}>
              <Input {...number("totalScore")} />
            </Field>
          </>
        )}
        {spec.type !== "exam" && (
          <Field label="希望完成的日期" error={errors.deadline} hint="选填，用来估算时间够不够">
            <Input type="date" {...optional("deadline")} />
          </Field>
        )}
        <Field label="每天学习分钟数" error={errors.dailyMinutes}>
          <Input
            type="number"
            min={10}
            max={720}
            value={spec.dailyMinutes || ""}
            onChange={(e) => set({ dailyMinutes: Number(e.target.value) })}
          />
        </Field>
        <Field label="讲解详细程度">
          <Select
            value={spec.detailLevel}
            onChange={(e) => set({ detailLevel: e.target.value as GoalSpec["detailLevel"] })}
          >
            {Object.entries(DETAIL_LEVELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <fieldset className="text-sm sm:col-span-2">
          <legend className="mb-2 font-medium">每周哪几天学习</legend>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((d, i) => {
              const day = i + 1;
              const on = spec.studyDays.includes(day);
              return (
                <label
                  key={d}
                  className="flex min-h-10 items-center gap-2 rounded-lg border border-line px-3 has-checked:border-accent has-checked:bg-accent-soft"
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      set({
                        studyDays: on
                          ? spec.studyDays.filter((x) => x !== day)
                          : [...spec.studyDays, day],
                      })
                    }
                  />
                  周{d}
                </label>
              );
            })}
          </div>
          {errors.studyDays && <p className="mt-1 text-xs text-bad">{errors.studyDays}</p>}
        </fieldset>
        <div className="sm:col-span-2">
          <Field label="当前水平" error={errors.currentLevel}>
            <Textarea {...text("currentLevel")} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="其他要求" hint="可以只学自己的薄弱点，例如只学物理力学，跳过已掌握的章节。">
            <Textarea {...text("notes")} />
          </Field>
        </div>
        {warning && !busy && (
          <div className="sm:col-span-2">
            <Notice tone="warn">
              <p className="font-medium">按现在的安排，很可能达不到目标</p>
              <p>
                AI 粗略估计还需要 {warning.low}～{warning.high} 小时，到 {warning.date} 只能学约{" "}
                {warning.available} 小时。
                {!longer && "只加时长也不够，建议降低目标或推迟日期。"}
                也可以在上面修改{spec.type === "exam" ? "目标分、" : "目标、"}
                日期或学习日，再点一次「
                {submitLabel}」。
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {longer && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => submit({ dailyMinutes: longer }, true)}
                  >
                    改成每天 {longer} 分钟并生成大纲
                  </Button>
                )}
                <Button type="button" variant="secondary" onClick={() => submit({}, true)}>
                  按原安排生成大纲
                </Button>
              </div>
            </Notice>
          </div>
        )}
        {error && (
          <div className="sm:col-span-2">
            <Notice tone="bad">{error}</Notice>
          </div>
        )}
        <div className="sm:col-span-2">
          {busy ? <Loading label={busyLabel} /> : <Button type="submit">{submitLabel}</Button>}
        </div>
      </form>
    </Card>
  );
}
