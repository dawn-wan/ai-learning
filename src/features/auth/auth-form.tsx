"use client";

import { useState } from "react";
import { Button, Card, Field, Input, Notice } from "@/components/ui";
import { call, errorText, openPage } from "@/lib/client";

const TEXT = {
  login: { title: "登录", action: "登录", busy: "正在登录" },
  register: { title: "注册", action: "注册", busy: "正在注册" },
  setup: { title: "设置账号", action: "保存并进入", busy: "正在保存" },
} as const;

export function AuthForm({
  mode,
  next = "/",
  children,
}: {
  mode: keyof typeof TEXT;
  next?: string;
  children?: React.ReactNode;
}) {
  const [form, setForm] = useState({ username: "", password: "", again: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const t = TEXT[mode];
  const isNew = mode !== "login";
  return (
    <Card>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (isNew && form.password !== form.again) return setError("两次输入的密码不一致");
          setBusy(true);
          setError("");
          try {
            await call(`/api/auth/${mode}`, "POST", {
              username: form.username,
              password: form.password,
            });
            openPage(next);
          } catch (e) {
            setError(errorText(e));
            setBusy(false);
          }
        }}
      >
        <h1 className="text-xl font-semibold">{t.title}</h1>
        {children}
        <Field label="用户名">
          <Input
            required
            autoFocus
            autoComplete="username"
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
          />
        </Field>
        <Field label="密码" hint={isNew ? "至少 8 位" : undefined}>
          <Input
            required
            type="password"
            autoComplete={isNew ? "new-password" : "current-password"}
            minLength={isNew ? 8 : undefined}
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </Field>
        {isNew && (
          <Field label="再输一次密码">
            <Input
              required
              type="password"
              autoComplete="new-password"
              value={form.again}
              onChange={(e) => setForm({ ...form, again: e.target.value })}
            />
          </Field>
        )}
        {error && <Notice tone="bad">{error}</Notice>}
        <Button type="submit" disabled={busy}>
          {busy ? t.busy : t.action}
        </Button>
      </form>
    </Card>
  );
}
