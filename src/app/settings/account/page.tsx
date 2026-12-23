import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { LogoutButton, PasswordForm } from "@/features/auth/account-settings";
import { requireUser } from "@/lib/current-user";

export const metadata: Metadata = { title: "账号" };

export default async function AccountPage() {
  const me = await requireUser();
  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <p>
          当前账号：<span className="font-medium">{me.name}</span>
        </p>
        <LogoutButton />
      </Card>
      <PasswordForm />
      {me.role !== "admin" && (
        <p className="text-sm text-muted">
          管理员可以查看你的目标、作答、错题和掌握情况，看不到你的密码。模型由管理员统一配置。
        </p>
      )}
    </div>
  );
}
