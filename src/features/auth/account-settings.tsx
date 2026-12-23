"use client";

import { useState } from "react";
import { Badge, Button, Card, Field, Input, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call, openPage } from "@/lib/client";
import type { CurrentUser, listUsers } from "./service";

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

export function UserAdmin({
  me,
  list,
  open,
}: {
  me: CurrentUser;
  list: Awaited<ReturnType<typeof listUsers>>;
  open: boolean;
}) {
  const [target, setTarget] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const { run, busy, error } = useAction();
  return (
    <Card>
      <h2 className="mb-2 font-semibold">用户管理</h2>
      <p className="mb-4 text-sm text-muted">
        每个人的目标、课程、错题、资料和模型 Key 互相看不到，管理员也看不到。
      </p>
      <label className="mb-4 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={open}
          disabled={busy}
          onChange={(e) =>
            run(() => call("/api/auth/registration", "PUT", { open: e.target.checked }))
          }
        />
        允许新用户注册
      </label>
      {error && <Notice tone="bad">{error}</Notice>}
      <ul className="divide-y divide-line">
        {list.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
            <span className="min-w-0 flex-1 break-words">{u.name}</span>
            {u.role === "admin" && <Badge>管理员</Badge>}
            {u.id !== me.id && target !== u.id && (
              <Button
                variant="ghost"
                onClick={() => {
                  setTarget(u.id);
                  setPassword("");
                }}
              >
                重设密码
              </Button>
            )}
            {target === u.id && (
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await run(() => call(`/api/users/${u.id}/password`, "PUT", { password }))) {
                    setTarget(null);
                  }
                }}
              >
                <Input
                  required
                  type="password"
                  minLength={8}
                  autoComplete="new-password"
                  aria-label={`${u.name} 的新密码`}
                  placeholder="新密码，至少 8 位"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <Button type="submit" disabled={busy}>
                  保存
                </Button>
                <Button variant="ghost" onClick={() => setTarget(null)}>
                  取消
                </Button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
