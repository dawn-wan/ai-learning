"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MathMarkdown } from "@/components/math-markdown";
import { Button, Card, Field, Notice, Textarea } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { PhotoInput } from "@/features/photos/photo-input";
import { call } from "@/lib/client";

export function AskForm({
  initial,
  photo,
  maxLength,
}: {
  initial: string;
  photo: boolean;
  maxLength: number;
}) {
  const router = useRouter();
  const [text, setText] = useState(initial);
  const { run, busy, error } = useAction();
  return (
    <Card>
      {photo && (
        <PhotoInput
          disabled={busy}
          onConfirm={(t) => setText((old) => (old.trim() ? `${old.trimEnd()}\n\n${t}` : t))}
        />
      )}
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await run(() => call<{ id: string }>("/api/asks", "POST", { text }), {
            refresh: false,
          });
          if (r) router.push(`/asks/${r.id}`);
        }}
      >
        <Field
          label="题目"
          hint="可以接着写上你的作答，或者哪里不懂，会一起讲。公式写成 x^2 这样也能看懂。"
        >
          <Textarea
            required
            className="min-h-40"
            maxLength={maxLength}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        {text.includes("$") && (
          <div>
            <p className="mb-1 text-xs text-muted">公式预览</p>
            <MathMarkdown className="rounded-lg bg-sunken p-3 text-sm">
              {text.replace(/\n/g, "  \n")}
            </MathMarkdown>
          </div>
        )}
        {error && <Notice tone="bad">{error}</Notice>}
        <Button type="submit" className="self-start" disabled={busy || !text.trim()}>
          开始解答
        </Button>
      </form>
    </Card>
  );
}
