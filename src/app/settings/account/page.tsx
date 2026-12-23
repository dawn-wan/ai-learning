import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { LogoutButton, PasswordForm, UserAdmin } from "@/features/auth/account-settings";
import { listUsers, registrationOpen } from "@/features/auth/service";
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
      {me.role === "admin" && (
        <UserAdmin me={me} list={await listUsers(me.id)} open={await registrationOpen()} />
      )}
    </div>
  );
}
