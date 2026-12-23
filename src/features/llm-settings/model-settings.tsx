"use client";

import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Notice,
  PageHeader,
  Select,
} from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call, errorText } from "@/lib/client";
import type { AvailableModel } from "@/llm/list-models";
import { TASKS, TIERS } from "@/llm/task";
import type { getLlmSettings } from "./service";

type Settings = Awaited<ReturnType<typeof getLlmSettings>>;
type Provider = Settings["providers"][number];
type Model = Settings["models"][number];

const PRESETS: { label: string; protocol: Provider["protocol"]; baseUrl: string }[] = [
  { label: "DeepSeek", protocol: "openai", baseUrl: "https://api.deepseek.com/v1" },
  {
    label: "通义千问",
    protocol: "openai",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  },
  { label: "Kimi", protocol: "openai", baseUrl: "https://api.moonshot.cn/v1" },
  { label: "智谱", protocol: "openai", baseUrl: "https://open.bigmodel.cn/api/paas/v4" },
  { label: "OpenAI", protocol: "openai", baseUrl: "https://api.openai.com/v1" },
  { label: "Ollama（本机）", protocol: "openai", baseUrl: "http://localhost:11434/v1" },
  { label: "Anthropic", protocol: "anthropic", baseUrl: "" },
  { label: "Google Gemini", protocol: "google", baseUrl: "" },
  { label: "其他（OpenAI 兼容）", protocol: "openai", baseUrl: "" },
];

const PROTOCOL_LABEL = {
  openai: "OpenAI 兼容",
  anthropic: "Anthropic",
  google: "Google",
  mock: "演示",
};

export function ModelSettings({ providers, models, routes }: Settings) {
  const [adding, setAdding] = useState(false);
  const demo = useAction();
  return (
    <>
      <PageHeader
        title="模型设置"
        description="添加一个厂商和一个模型就能开始用。Key 加密保存在本机数据库里，只会发送给你填写的接口地址。"
        actions={!adding && <Button onClick={() => setAdding(true)}>添加厂商</Button>}
      />
      <div className="flex flex-col gap-4">
        {adding && <ProviderForm onDone={() => setAdding(false)} />}
        {!providers.length && !adding && (
          <EmptyState
            title="还没有配置模型"
            action={
              <Button
                variant="secondary"
                disabled={demo.busy}
                onClick={() => demo.run(() => call("/api/llm/demo", "POST"))}
              >
                先用演示模型体验
              </Button>
            }
          >
            演示模型不需要 Key，内容是固定的样例，只能用来熟悉流程，不能真正学习。
          </EmptyState>
        )}
        {demo.error && <Notice tone="bad">{demo.error}</Notice>}
        {providers.map((p) => (
          <ProviderCard
            key={p.id}
            provider={p}
            models={models.filter((m) => m.providerId === p.id)}
          />
        ))}
        {models.length > 0 && <Routes providers={providers} models={models} routes={routes} />}
      </div>
    </>
  );
}

function ProviderForm({ provider, onDone }: { provider?: Provider; onDone: () => void }) {
  const [form, setForm] = useState({
    name: provider?.name ?? PRESETS[0].label,
    protocol: provider?.protocol ?? PRESETS[0].protocol,
    baseUrl: provider?.baseUrl ?? PRESETS[0].baseUrl,
    apiKey: "",
  });
  const { run, busy, error } = useAction();
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  async function save() {
    const body = { ...form, apiKey: form.apiKey || undefined, enabled: provider?.enabled ?? true };
    const done = await run(() =>
      provider
        ? call(`/api/llm/providers/${provider.id}`, "PUT", body)
        : call("/api/llm/providers", "POST", body),
    );
    if (done) onDone();
  }

  return (
    <Card>
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {!provider && (
          <Field label="厂商">
            <Select
              onChange={(e) => {
                const p = PRESETS[Number(e.target.value)];
                set({ name: p.label, protocol: p.protocol, baseUrl: p.baseUrl });
              }}
            >
              {PRESETS.map((p, i) => (
                <option key={p.label} value={i}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="名称">
          <Input required value={form.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        {form.protocol !== "mock" && (
          <>
            <Field
              label="接口地址"
              hint={
                form.protocol === "openai" ? "以厂商文档为准，通常以 /v1 结尾" : "留空用官方地址"
              }
            >
              <Input
                type="url"
                required={form.protocol === "openai"}
                value={form.baseUrl}
                onChange={(e) => set({ baseUrl: e.target.value })}
              />
            </Field>
            <Field
              label="API Key"
              hint={
                provider?.keyLast4
                  ? `已保存，末 4 位 ${provider.keyLast4}；留空表示不修改`
                  : "本机 Ollama 可以不填"
              }
            >
              <Input
                type="password"
                autoComplete="off"
                value={form.apiKey}
                onChange={(e) => set({ apiKey: e.target.value })}
              />
            </Field>
          </>
        )}
        {error && (
          <div className="sm:col-span-2">
            <Notice tone="bad">{error}</Notice>
          </div>
        )}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" disabled={busy}>
            保存
          </Button>
          <Button variant="ghost" onClick={onDone}>
            取消
          </Button>
        </div>
      </form>
    </Card>
  );
}

function ProviderCard({ provider, models }: { provider: Provider; models: Model[] }) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const { run, busy, error } = useAction();
  if (editing) return <ProviderForm provider={provider} onDone={() => setEditing(false)} />;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{provider.name}</h2>
        <Badge>{PROTOCOL_LABEL[provider.protocol]}</Badge>
        {!provider.enabled && <Badge tone="warn">已停用</Badge>}
        <div className="ml-auto flex gap-1">
          <Button variant="ghost" onClick={() => setEditing(true)}>
            编辑
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() =>
              run(() =>
                call(`/api/llm/providers/${provider.id}`, "PUT", {
                  name: provider.name,
                  protocol: provider.protocol,
                  baseUrl: provider.baseUrl,
                  enabled: !provider.enabled,
                }),
              )
            }
          >
            {provider.enabled ? "停用" : "启用"}
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (confirm(`删除「${provider.name}」和它的全部模型？`)) {
                run(() => call(`/api/llm/providers/${provider.id}`, "DELETE"));
              }
            }}
          >
            删除
          </Button>
        </div>
      </div>
      <p className="mt-1 text-sm break-all text-muted">
        {provider.baseUrl || (provider.protocol === "mock" ? "固定样例，不联网" : "官方地址")}
        {provider.keyLast4 && ` · Key 末 4 位 ${provider.keyLast4}`}
      </p>
      {error && <Notice tone="bad">{error}</Notice>}
      <ul className="mt-4 flex flex-col gap-2">
        {models.map((m) => (
          <ModelRow key={m.id} model={m} />
        ))}
      </ul>
      {provider.protocol !== "mock" &&
        (adding ? (
          <ModelForm
            providerId={provider.id}
            added={models.map((m) => m.modelId)}
            onDone={() => setAdding(false)}
          />
        ) : (
          <Button variant="secondary" className="mt-3" onClick={() => setAdding(true)}>
            添加模型
          </Button>
        ))}
    </Card>
  );
}

function ModelRow({ model }: { model: Model }) {
  const { run, busy, error } = useAction();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li>
        <ModelForm providerId={model.providerId} model={model} onDone={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className="rounded-lg bg-bg px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium break-all">{model.modelId}</span>
        {model.capabilities.embedding && <Badge>向量</Badge>}
        {model.capabilities.vision && <Badge>看图</Badge>}
        <span className="text-muted">
          输入 {model.priceIn} / 输出 {model.priceOut} 元每百万 token
        </span>
        <div className="ml-auto flex gap-1">
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => run(() => call(`/api/llm/models/${model.id}/test`, "POST"))}
          >
            {busy ? "测试中" : "测试连接"}
          </Button>
          <Button variant="ghost" onClick={() => setEditing(true)}>
            编辑
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (confirm(`删除模型「${model.modelId}」？`)) {
                run(() => call(`/api/llm/models/${model.id}`, "DELETE"));
              }
            }}
          >
            删除
          </Button>
        </div>
      </div>
      {(error || model.lastTestMessage) && (
        <p className={error || !model.lastTestOk ? "text-sm text-bad" : "text-sm text-good"}>
          {error || model.lastTestMessage}
        </p>
      )}
    </li>
  );
}

/** 从厂商获取的模型列表。输入框里的文字用来筛选；获取不到时不影响手动填写。 */
function ModelPicker({
  providerId,
  value,
  added,
  onPick,
}: {
  providerId: string;
  value: string;
  added: string[];
  onPick: (m: AvailableModel) => void;
}) {
  const [state, setState] = useState<{ list?: AvailableModel[]; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let stale = false;
    call<AvailableModel[]>(`/api/llm/providers/${providerId}/models`)
      .then((list) => !stale && setState({ list }))
      .catch((e) => !stale && setState({ error: errorText(e) }));
    return () => void (stale = true);
  }, [providerId, attempt]);

  if (state.error) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <span>没能自动获取模型：{state.error}。可以直接填写模型 ID。</span>
        <Button
          variant="ghost"
          onClick={() => {
            setState({});
            setAttempt(attempt + 1);
          }}
        >
          重新获取
        </Button>
      </div>
    );
  }
  if (!state.list) return <p className="text-sm text-muted">正在获取模型列表</p>;
  const { list } = state;
  const word = value.trim().toLowerCase();
  // 已经选中一个时显示全部，方便改选
  const shown = list.some((m) => m.id === value)
    ? list
    : list.filter((m) => m.id.toLowerCase().includes(word));
  return (
    <div>
      <p className="mb-2 text-xs text-muted">
        {shown.length
          ? `厂商提供 ${list.length} 个模型，点一下选中，也可以在上面输入文字筛选`
          : `厂商提供的 ${list.length} 个模型里没有匹配的，会按你填写的 ID 添加`}
      </p>
      <ul aria-label="可选模型" className="flex max-h-56 flex-wrap gap-2 overflow-y-auto">
        {shown.map((m) => (
          <li key={m.id}>
            <Button
              variant={m.id === value ? "primary" : "secondary"}
              aria-pressed={m.id === value}
              disabled={added.includes(m.id)}
              className="break-all"
              onClick={() => onPick(m)}
            >
              {m.id}
              {added.includes(m.id) && "（已添加）"}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ModelForm({
  providerId,
  model,
  added = [],
  onDone,
}: {
  providerId: string;
  model?: Model;
  /** 这个厂商已经添加的模型 */
  added?: string[];
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    modelId: model?.modelId ?? "",
    priceIn: String(model?.priceIn ?? 0),
    priceOut: String(model?.priceOut ?? 0),
    vision: model?.capabilities.vision ?? false,
    embedding: model?.capabilities.embedding ?? false,
  });
  const { run, busy, error } = useAction();
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  async function save() {
    const body = {
      modelId: form.modelId,
      priceIn: Number(form.priceIn) || 0,
      priceOut: Number(form.priceOut) || 0,
      contextWindow: model?.contextWindow ?? null,
      capabilities: {
        jsonMode: model?.capabilities.jsonMode ?? "none",
        vision: form.vision,
        embedding: form.embedding,
      },
    };
    const done = await run(async () => {
      if (model) return call(`/api/llm/models/${model.id}`, "PUT", body);
      const created = await call<{ id: string }>(
        `/api/llm/providers/${providerId}/models`,
        "POST",
        body,
      );
      // 添加后立即测试，同时识别模型支持的输出方式
      return call(`/api/llm/models/${created.id}/test`, "POST");
    });
    if (done) onDone();
  }

  return (
    <form
      className="mt-3 grid gap-4 rounded-lg bg-bg p-4 sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label="模型 ID" hint={model ? "以厂商文档为准" : "从下面选，或自己填写"}>
        <Input
          required
          autoFocus
          value={form.modelId}
          onChange={(e) => set({ modelId: e.target.value })}
        />
      </Field>
      <Field label="输入价格" hint="元每百万 token，用于估算费用">
        <Input
          type="number"
          min={0}
          step="any"
          value={form.priceIn}
          onChange={(e) => set({ priceIn: e.target.value })}
        />
      </Field>
      <Field label="输出价格" hint="元每百万 token">
        <Input
          type="number"
          min={0}
          step="any"
          value={form.priceOut}
          onChange={(e) => set({ priceOut: e.target.value })}
        />
      </Field>
      {!model && (
        <div className="sm:col-span-3">
          <ModelPicker
            providerId={providerId}
            value={form.modelId}
            added={added}
            onPick={(m) => set({ modelId: m.id, embedding: m.embedding })}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-4 text-sm sm:col-span-3">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={form.vision}
            onChange={(e) => set({ vision: e.target.checked })}
          />
          支持看图
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={form.embedding}
            onChange={(e) => set({ embedding: e.target.checked })}
          />
          这是向量模型（用于题目去重，可以不配）
        </label>
      </div>
      {error && (
        <div className="sm:col-span-3">
          <Notice tone="bad">{error}</Notice>
        </div>
      )}
      <div className="flex gap-2 sm:col-span-3">
        <Button type="submit" disabled={busy}>
          {busy ? "保存并测试中" : model ? "保存" : "添加并测试"}
        </Button>
        <Button variant="ghost" onClick={onDone}>
          取消
        </Button>
      </div>
    </form>
  );
}

function Routes({ providers, models, routes }: Settings) {
  const textModels = models.filter((m) => !m.capabilities.embedding);
  const embedModels = models.filter((m) => m.capabilities.embedding);
  const row = (
    scope: "default" | "tier" | "task",
    scopeKey: string,
    label: string,
    list: Model[],
    empty: string,
  ) => (
    <RouteRow
      key={scope + scopeKey}
      {...{ scope, scopeKey, label, providers, empty }}
      models={list}
      route={routes.find((r) => r.scope === scope && r.scopeKey === scopeKey)}
    />
  );
  return (
    <Card>
      <h2 className="font-semibold">哪个任务用哪个模型</h2>
      <p className="mt-1 text-sm text-muted">
        只设默认模型即可。校验题目时，如果「独立解题校验」用另一个模型，更容易发现错题。
      </p>
      <div className="mt-4 flex flex-col gap-3">
        {row("default", "", "默认模型", textModels, "未设置")}
        <details>
          <summary className="py-1 text-sm text-accent">按档位或任务单独指定</summary>
          <div className="mt-3 flex flex-col gap-3">
            {Object.entries(TIERS).map(([k, v]) =>
              row("tier", k, `档位：${v}`, textModels, "跟随默认"),
            )}
            {Object.entries(TASKS).map(([k, v]) =>
              k === "embed"
                ? row("task", k, v.label, embedModels, "不使用")
                : row("task", k, v.label, textModels, `跟随档位（${TIERS[v.tier!]}）`),
            )}
          </div>
        </details>
      </div>
    </Card>
  );
}

function RouteRow({
  scope,
  scopeKey,
  label,
  providers,
  models,
  route,
  empty,
}: {
  scope: string;
  scopeKey: string;
  label: string;
  providers: Provider[];
  models: Model[];
  route?: Settings["routes"][number];
  empty: string;
}) {
  const { run, busy, error } = useAction();
  const save = (modelId: string, fallbackModelId: string) =>
    run(() =>
      call("/api/llm/routes", "PUT", {
        scope,
        scopeKey,
        modelId: modelId || null,
        fallbackModelId: fallbackModelId || null,
      }),
    );
  const options = models.map((m) => (
    <option key={m.id} value={m.id}>
      {providers.find((p) => p.id === m.providerId)?.name} / {m.modelId}
    </option>
  ));
  return (
    <div className="grid items-center gap-2 text-sm sm:grid-cols-[9rem_1fr_1fr]">
      <span>{label}</span>
      <Select
        aria-label={`${label}：首选`}
        disabled={busy}
        value={route?.modelId ?? ""}
        onChange={(e) => save(e.target.value, route?.fallbackModelId ?? "")}
      >
        <option value="">{empty}</option>
        {options}
      </Select>
      <Select
        aria-label={`${label}：备用`}
        disabled={busy || !route}
        value={route?.fallbackModelId ?? ""}
        onChange={(e) => save(route!.modelId, e.target.value)}
      >
        <option value="">无备用</option>
        {options}
      </Select>
      {error && <span className="text-bad sm:col-span-3">{error}</span>}
    </div>
  );
}
