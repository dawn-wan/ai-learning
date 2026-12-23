"use client";

import { MathMarkdown } from "@/components/math-markdown";
import { cn, Field, Input, Textarea } from "@/components/ui";
import { PhotoAnswer } from "@/features/photos/photo-answer";
import type { PracticeQuestion } from "./service";
import type { StudentAnswer } from "./types";

/** 各题型的作答控件。value 为空表示还没作答。 */
export function AnswerInput({
  question: q,
  value,
  onChange,
  disabled,
  note = "草稿自动保存在本机",
  photo = false,
}: {
  question: Pick<PracticeQuestion, "id" | "type" | "options" | "blankCount">;
  value: StudentAnswer | null;
  onChange: (v: StudentAnswer) => void;
  disabled: boolean;
  /** 长作答下面的保存说明 */
  note?: string;
  /** 是否安装了拍照识别 */
  photo?: boolean;
}) {
  if (q.type === "single" || q.type === "multiple") {
    const keys = value?.kind === "choice" ? value.keys : [];
    return (
      <fieldset disabled={disabled} className="flex flex-col gap-2">
        <legend className="sr-only">选项</legend>
        {q.options.map((o) => {
          const on = keys.includes(o.key);
          return (
            <Choice key={o.key} on={on}>
              <input
                type={q.type === "single" ? "radio" : "checkbox"}
                name={q.id}
                checked={on}
                aria-label={`选项 ${o.key}`}
                onChange={() =>
                  onChange({
                    kind: "choice",
                    keys:
                      q.type === "single"
                        ? [o.key]
                        : on
                          ? keys.filter((k) => k !== o.key)
                          : [...keys, o.key].sort(),
                  })
                }
              />
              <span className="font-medium">{o.key}.</span>
              <MathMarkdown className="min-w-0 flex-1">{o.text}</MathMarkdown>
            </Choice>
          );
        })}
      </fieldset>
    );
  }
  if (q.type === "judge") {
    return (
      <fieldset disabled={disabled} className="grid grid-cols-2 gap-2">
        <legend className="sr-only">判断</legend>
        {[true, false].map((v) => {
          const on = value?.kind === "judge" && value.value === v;
          return (
            <Choice key={String(v)} on={on}>
              <input
                type="radio"
                name={q.id}
                checked={on}
                onChange={() => onChange({ kind: "judge", value: v })}
              />
              {v ? "正确" : "错误"}
            </Choice>
          );
        })}
      </fieldset>
    );
  }
  if (q.type === "fill") {
    const blanks =
      value?.kind === "fill" ? value.blanks : Array.from({ length: q.blankCount }, () => "");
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        {blanks.map((b, i) => (
          <Field key={i} label={blanks.length > 1 ? `第 ${i + 1} 空` : "答案"}>
            <Input
              value={b}
              disabled={disabled}
              autoComplete="off"
              placeholder="例如 1/2、√3、x^2+1"
              onChange={(e) =>
                onChange({
                  kind: "fill",
                  blanks: blanks.map((x, j) => (j === i ? e.target.value : x)),
                })
              }
            />
          </Field>
        ))}
      </div>
    );
  }
  const text = value?.kind === "text" ? value.text : "";
  return (
    <>
      {photo && !disabled && (
        <PhotoAnswer
          key={q.id}
          questionId={q.id}
          disabled={disabled}
          onConfirm={(t) =>
            onChange({ kind: "text", text: text.trim() ? `${text.trimEnd()}\n${t}` : t })
          }
        />
      )}
      <Field label="你的解答" hint={`${text.length} 字，可以用 $x^2$ 写公式；${note}`}>
        <Textarea
          className="min-h-48"
          value={text}
          disabled={disabled}
          onChange={(e) => onChange({ kind: "text", text: e.target.value })}
        />
      </Field>
    </>
  );
}

function Choice({ on, children }: { on: boolean; children: React.ReactNode }) {
  return (
    <label
      className={cn(
        "flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-4 py-2 text-sm",
        on ? "border-accent bg-accent-soft" : "border-line bg-surface hover:bg-sunken",
      )}
    >
      {children}
    </label>
  );
}

export function isAnswered(v: StudentAnswer | null): v is StudentAnswer {
  if (!v) return false;
  if (v.kind === "choice") return v.keys.length > 0;
  if (v.kind === "fill") return v.blanks.some((b) => b.trim());
  if (v.kind === "text") return v.text.trim().length > 0;
  return true;
}
