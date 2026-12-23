"use client";

import { useState } from "react";
import { Button, Card, Field, Input, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call, openPage } from "@/lib/client";

export function LogoutButton() {
  const { run, busy } = useAction();
  return (
    <Button
      variant="secondary"
      disabled={busy}
      onClick={async () => {
        if (await run(() => call("/api/auth/logout", "POST"), { refresh: false })) {
          openPage("/login");
        }
      }}
    >
      退出登录
    </Button>
  );
}

export function PasswordForm() {
  const empty = { current: "", next: "", again: "" };
  const [form, setForm] = useState(empty);
  const [done, setDone] = useState(false);
  const { run, busy, error, setError } = useAction();
  return (
    <Card>
      <h2 className="mb-4 font-semibold">修改密码</h2>
      <form
        className="flex max-w-sm flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setDone(false);
          if (form.next !== form.again) return setError("两次输入的新密码不一致");
          const ok = await run(() =>
            call("/api/auth/password", "PUT", { current: form.current, next: form.next }),
          );
          if (ok) {
            setForm(empty);
            setDone(true);
          }
        }}
      >
        {(
          [
            ["current", "当前密码", "current-password"],
            ["next", "新密码", "new-password"],
            ["again", "再输一次新密码", "new-password"],
          ] as const
        ).map(([key, label, complete]) => (
          <Field key={key} label={label} hint={key === "next" ? "至少 8 位" : undefined}>
            <Input
              required
              type="password"
              autoComplete={complete}
              minLength={key === "current" ? undefined : 8}
              value={form[key]}
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            />
          </Field>
        ))}
        {error && <Notice tone="bad">{error}</Notice>}
        {done && <Notice>密码已修改，其他设备需要重新登录。</Notice>}
        <Button type="submit" className="self-start" disabled={busy}>
          修改密码
        </Button>
      </form>
    </Card>
  );
}
