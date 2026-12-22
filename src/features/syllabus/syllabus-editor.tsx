"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, Field, Input, Notice, Textarea, type Tone } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";
import type { KpSource } from "@/db/schema";

type Node = {
  id: string;
  name: string;
  description: string;
  requirement: string;
  importance: number;
  estMinutes: number;
  weight: number;
  source: KpSource;
  sourceQuote: string | null;
};
type Point = Node & { prerequisites: string[] };
type Module = Node & { points: Point[] };

const SOURCE: Record<KpSource, { label: string; tone: Tone }> = {
  official: { label: "来自大纲", tone: "good" },
  user_confirmed: { label: "已核对", tone: "accent" },
  ai_unverified: { label: "未核对", tone: "warn" },
};

export function SyllabusEditor({
  goalId,
  syllabusId,
  modules,
}: {
  goalId: string;
  syllabusId: string;
  modules: Module[];
}) {
  const [importing, setImporting] = useState(false);
  const [adding, setAdding] = useState(false);
  const { run, busy, error } = useAction();
  const unverified = modules.flatMap((m) => m.points).filter((p) => p.source === "ai_unverified");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => setImporting(!importing)}>导入官方大纲</Button>
        <Button variant="secondary" onClick={() => setAdding(true)}>
          新增模块
        </Button>
        {unverified.length > 0 && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              if (confirm(`确认已经核对过全部 ${unverified.length} 个未核对的知识点？`)) {
                run(() => call(`/api/syllabi/${syllabusId}/confirm`, "POST"));
              }
            }}
          >
            全部标为已核对（{unverified.length}）
          </Button>
        )}
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      {importing && <ImportForm goalId={goalId} onClose={() => setImporting(false)} />}
      {adding && (
        <Card>
          <NodeForm syllabusId={syllabusId} parentId={null} onDone={() => setAdding(false)} />
        </Card>
      )}
      {modules.map((m) => (
        <ModuleCard key={m.id} module={m} syllabusId={syllabusId} />
      ))}
    </div>
  );
}

function ImportForm({ goalId, onClose }: { goalId: string; onClose: () => void }) {
  const [text, setText] = useState("");
  const { run, busy, error, setError } = useAction();
  return (
    <Card className="flex flex-col gap-4">
      <p className="text-sm leading-6 text-muted">
        粘贴官方考试说明或教材目录。系统只收录能在原文里找到出处的内容，名称相近的知识点会改标为「来自大纲」，缺少的会补上。
      </p>
      <Field label="大纲内容">
        <Textarea className="min-h-48" value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Field label="或者选择文本文件" hint="支持 .txt 和 .md，UTF-8 编码">
        <Input
          type="file"
          accept=".txt,.md,text/plain,text/markdown"
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            if (!file) return;
            if (file.size > 1_000_000) return setError("文件超过 1 MB，请分次导入");
            setText(await file.text());
          }}
        />
      </Field>
      {error && <Notice tone="bad">{error}</Notice>}
      <div className="flex gap-2">
        <Button
          disabled={busy || text.trim().length < 20}
          onClick={async () => {
            if (await run(() => call(`/api/goals/${goalId}/import`, "POST", { text }))) onClose();
          }}
        >
          开始导入
        </Button>
        <Button variant="ghost" onClick={onClose}>
          取消
        </Button>
      </div>
    </Card>
  );
}

function ModuleCard({ module: m, syllabusId }: { module: Module; syllabusId: string }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  return (
    <Card>
      {editing ? (
        <NodeForm
          node={m}
          syllabusId={syllabusId}
          parentId={null}
          onDone={() => setEditing(false)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">{m.name}</h2>
          <span className="text-sm text-muted">
            占 {m.weight.toFixed(1)}% · {m.points.length} 个知识点
          </span>
          <NodeActions node={m} onEdit={() => setEditing(true)} />
        </div>
      )}
      <ul className="mt-3 divide-y divide-line">
        {m.points.map((p) => (
          <PointRow key={p.id} point={p} syllabusId={syllabusId} parentId={m.id} />
        ))}
      </ul>
      {adding ? (
        <NodeForm syllabusId={syllabusId} parentId={m.id} onDone={() => setAdding(false)} />
      ) : (
        <Button variant="ghost" className="mt-2" onClick={() => setAdding(true)}>
          新增知识点
        </Button>
      )}
    </Card>
  );
}

function PointRow({
  point: p,
  syllabusId,
  parentId,
}: {
  point: Point;
  syllabusId: string;
  parentId: string;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li className="py-3">
        <NodeForm
          node={p}
          syllabusId={syllabusId}
          parentId={parentId}
          onDone={() => setEditing(false)}
        />
      </li>
    );
  }
  return (
    <li className="py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{p.name}</span>
        <Badge tone={SOURCE[p.source].tone}>{SOURCE[p.source].label}</Badge>
        <span className="text-muted">
          占 {p.weight.toFixed(1)}% · {p.estMinutes} 分钟
        </span>
        <NodeActions node={p} onEdit={() => setEditing(true)} />
      </div>
      {p.description && <p className="mt-1 leading-6 text-muted">{p.description}</p>}
      {p.requirement && <p className="mt-1 leading-6 text-muted">要求：{p.requirement}</p>}
      {p.prerequisites.length > 0 && (
        <p className="mt-1 text-muted">先学：{p.prerequisites.join("、")}</p>
      )}
      {p.sourceQuote && <p className="mt-1 text-muted">大纲原文：「{p.sourceQuote}」</p>}
    </li>
  );
}

function NodeActions({ node, onEdit }: { node: Node; onEdit: () => void }) {
  const { run, busy, error } = useAction();
  const url = `/api/knowledge-points/${node.id}`;
  async function remove() {
    const impact = await run(
      () => call<{ points: number; lessons: number; dependents: number }>(url),
      { refresh: false },
    );
    if (!impact) return;
    const parts = [
      impact.points && `${impact.points} 个知识点会一起删除`,
      impact.lessons && `${impact.lessons} 节已生成的课会受影响`,
      impact.dependents && `有 ${impact.dependents} 条关系以它为前置`,
    ].filter(Boolean);
    if (confirm(`删除「${node.name}」？${parts.length ? `\n${parts.join("；")}。` : ""}`)) {
      run(() => call(url, "DELETE"));
    }
  }
  const move = (direction: "up" | "down") => run(() => call(`${url}/move`, "POST", { direction }));
  return (
    <span className="ml-auto flex items-center">
      {error && <span className="text-sm text-bad">{error}</span>}
      <Button
        variant="ghost"
        className="px-2"
        aria-label={`上移 ${node.name}`}
        disabled={busy}
        onClick={() => move("up")}
      >
        <ArrowUp aria-hidden className="size-4" />
      </Button>
      <Button
        variant="ghost"
        className="px-2"
        aria-label={`下移 ${node.name}`}
        disabled={busy}
        onClick={() => move("down")}
      >
        <ArrowDown aria-hidden className="size-4" />
      </Button>
      <Button variant="ghost" className="px-3" aria-label={`编辑 ${node.name}`} onClick={onEdit}>
        编辑
      </Button>
      <Button
        variant="ghost"
        className="px-3"
        aria-label={`删除 ${node.name}`}
        disabled={busy}
        onClick={remove}
      >
        删除
      </Button>
    </span>
  );
}

function NodeForm({
  node,
  syllabusId,
  parentId,
  onDone,
}: {
  node?: Node;
  syllabusId: string;
  parentId: string | null;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    name: node?.name ?? "",
    description: node?.description ?? "",
    requirement: node?.requirement ?? "",
    importance: String(node?.importance ?? 3),
    estMinutes: String(node?.estMinutes ?? 20),
  });
  const { run, busy, error } = useAction();
  const bind = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });
  const isPoint = parentId !== null;
  return (
    <form
      className="grid gap-4 rounded-lg bg-bg p-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const body = {
          ...form,
          importance: Number(form.importance),
          estMinutes: Number(form.estMinutes),
        };
        const ok = await run(() =>
          node
            ? call(`/api/knowledge-points/${node.id}`, "PATCH", body)
            : call(`/api/syllabi/${syllabusId}/points`, "POST", { ...body, parentId }),
        );
        if (ok) onDone();
      }}
    >
      <Field label={isPoint ? "知识点名称" : "模块名称"}>
        <Input required autoFocus {...bind("name")} />
      </Field>
      <Field label="说明">
        <Input {...bind("description")} />
      </Field>
      {isPoint && (
        <>
          <Field label="考查要求">
            <Input {...bind("requirement")} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="重要程度（1～5）">
              <Input type="number" min={1} max={5} {...bind("importance")} />
            </Field>
            <Field label="预计分钟">
              <Input type="number" min={5} max={120} {...bind("estMinutes")} />
            </Field>
          </div>
        </>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={busy}>
          保存
        </Button>
        <Button variant="ghost" onClick={onDone}>
          取消
        </Button>
      </div>
    </form>
  );
}
