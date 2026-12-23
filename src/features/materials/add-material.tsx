"use client";

import { useState } from "react";
import { Button, Card, cn, Field, Input, Notice, Textarea } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call, upload } from "@/lib/client";
import { ACCEPT, MAX_FILE_MB } from "./types";

const TABS = { file: "上传文件", url: "网址", text: "粘贴文字" } as const;
type Tab = keyof typeof TABS;

export function AddMaterial({ goalId }: { goalId: string }) {
  const [tab, setTab] = useState<Tab>("file");
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState({ url: "", name: "", text: "" });
  const [version, setVersion] = useState(0);
  const { run, busy, error } = useAction();
  const path = `/api/goals/${goalId}/materials`;
  const tooBig = !!file && file.size > MAX_FILE_MB * 1024 * 1024;
  return (
    <Card>
      <div role="tablist" aria-label="导入方式" className="mb-4 flex gap-2 text-sm">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={t === tab}
            onClick={() => setTab(t)}
            className={cn(
              "rounded-lg px-3 py-2",
              t === tab ? "bg-accent-soft text-accent" : "bg-sunken text-muted hover:text-fg",
            )}
          >
            {TABS[t]}
          </button>
        ))}
      </div>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await run(() =>
            tab === "file"
              ? upload(path, file!)
              : call(
                  path,
                  "POST",
                  tab === "url"
                    ? { from: "url", url: form.url.trim() }
                    : { from: "text", name: form.name, text: form.text },
                ),
          );
          if (ok) {
            setFile(null);
            setForm({ url: "", name: "", text: "" });
            setVersion(version + 1);
          }
        }}
      >
        {tab === "file" && (
          <Field
            label="文件"
            hint={`PDF、Word（.docx）、网页或文本，不超过 ${MAX_FILE_MB} MB。扫描版 PDF 没有文字，不能导入。`}
            error={tooBig ? `文件不能超过 ${MAX_FILE_MB} MB` : undefined}
          >
            <Input
              key={version}
              type="file"
              accept={ACCEPT}
              required
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </Field>
        )}
        {tab === "url" && (
          <Field label="网址" hint="只导入这一页的文字，需要登录才能看的网页打不开。">
            <Input
              type="url"
              required
              placeholder="https://"
              value={form.url}
              onChange={(e) => setForm({ ...form, url: e.target.value })}
            />
          </Field>
        )}
        {tab === "text" && (
          <>
            <Field label="资料名称">
              <Input
                required
                maxLength={100}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <Field label="内容">
              <Textarea
                required
                className="min-h-40"
                value={form.text}
                onChange={(e) => setForm({ ...form, text: e.target.value })}
              />
            </Field>
          </>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || (tab === "file" && (!file || tooBig))}>
            {busy ? "正在上传" : "导入"}
          </Button>
          <span className="text-xs text-muted">
            请只导入你有权使用的资料，内容只有你自己能看到。
          </span>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
      </form>
    </Card>
  );
}
