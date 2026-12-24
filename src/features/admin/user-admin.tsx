"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Card, Field, Input, Notice } from "@/components/ui";
import { useAction } from "@/components/use-action";
import { call } from "@/lib/client";
import type { UserStats } from "./service";

function AddUser() {
  const empty = { username: "", password: "" };
  const [form, setForm] = useState(empty);
  const [added, setAdded] = useState("");
  const { run, busy, error } = useAction();
  return (
    <Card>
      <h2 className="mb-1 font-semibold">添加用户</h2>
      <p className="mb-4 text-sm text-muted">
        设好用户名和初始密码后告诉对方，对方登录后可以自己改密码。
      </p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setAdded("");
          if (await run(() => call("/api/users", "POST", form))) {
            setAdded(form.username);
            setForm(empty);
          }
        }}
      >
        <Field label="用户名">
          <Input
            required
            autoComplete="off"
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
          />
        </Field>
        <Field label="初始密码">
          <Input
            required
            type="password"
            minLength={8}
            autoComplete="new-password"
            placeholder="至少 8 位"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </Field>
        <Button type="submit" disabled={busy}>
          添加
        </Button>
      </form>
      <div className="mt-3 empty:hidden">
        {error && <Notice tone="bad">{error}</Notice>}
        {added && <Notice tone="good">已添加「{added}」。</Notice>}
      </div>
    </Card>
  );
}

function GoalLimits({ user, onClose }: { user: UserStats; onClose: () => void }) {
  const { run, busy, error } = useAction();
  return (
    <form
      aria-label={`${user.name}的目标额度`}
      className="flex w-full flex-wrap items-end gap-3 rounded-lg bg-sunken p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        const saved = await run(() =>
          call(`/api/users/${user.id}/goal-limits`, "PUT", {
            maxGoals: Number(values.get("maxGoals")),
            dailyGoalOperations: Number(values.get("dailyGoalOperations")),
          }),
        );
        if (saved) onClose();
      }}
    >
      <Field label="目标数量上限">
        <Input name="maxGoals" type="number" min={0} required defaultValue={user.maxGoals} />
      </Field>
      <Field label="每日操作上限">
        <Input
          name="dailyGoalOperations"
          type="number"
          min={0}
          required
          defaultValue={user.dailyGoalOperations}
        />
      </Field>
      <Button type="submit" disabled={busy}>
        保存额度
      </Button>
      <Button variant="ghost" disabled={busy} onClick={onClose}>
        取消
      </Button>
      {error && <Notice tone="bad">{error}</Notice>}
    </form>
  );
}

export function UserAdmin({ me, list, open }: { me: string; list: UserStats[]; open: boolean }) {
  const [target, setTarget] = useState<string | null>(null);
  const [quotaTarget, setQuotaTarget] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const { run, busy, error } = useAction();
  return (
    <div className="flex flex-col gap-4">
      <AddUser />
      <Card>
        <h2 className="mb-1 font-semibold">全部用户</h2>
        <p className="mb-4 text-sm text-muted">可以查看用户的学习情况并调整目标额度。</p>
        <label className="mb-4 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={open}
            disabled={busy}
            onChange={(e) =>
              run(() => call("/api/auth/registration", "PUT", { open: e.target.checked }))
            }
          />
          允许新用户自己注册
        </label>
        {error && <Notice tone="bad">{error}</Notice>}
        <ul className="divide-y divide-line">
          {list.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium break-words">{u.name}</span>
                  {u.role === "admin" && <Badge>管理员</Badge>}
                </p>
                <p className="mt-1 text-muted">
                  {u.goals} 个目标 · 作答 {u.answered} 题 · 近 30 天模型费用 {u.cost.toFixed(2)} 元
                  {u.lastAnswerAt &&
                    ` · 最近作答 ${new Date(u.lastAnswerAt).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })}`}
                </p>
                <p className="mt-1 text-muted">
                  最多保留 {u.maxGoals} 个目标 · 每天可操作 {u.dailyGoalOperations} 次
                </p>
              </div>
              {target !== u.id && (
                <>
                  <Link
                    href={`/settings/users/${u.id}`}
                    aria-label={`查看${u.name}的学习情况`}
                    className="text-accent hover:underline"
                  >
                    学习情况
                  </Link>
                  {quotaTarget !== u.id && (
                    <Button variant="ghost" onClick={() => setQuotaTarget(u.id)}>
                      设置目标额度
                    </Button>
                  )}
                  {u.id !== me && (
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
                </>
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
              {quotaTarget === u.id && <GoalLimits user={u} onClose={() => setQuotaTarget(null)} />}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
