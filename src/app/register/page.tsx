import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/ui";
import { AuthForm } from "@/features/auth/auth-form";
import { registrationOpen } from "@/features/auth/service";
import { getCurrentUser } from "@/lib/current-user";

export const metadata: Metadata = { title: "注册" };

export default async function RegisterPage() {
  if (await getCurrentUser()) redirect("/");
  if (!(await registrationOpen())) {
    return <EmptyState title="没有开放注册">请联系管理员在「设置 → 账号」里开启。</EmptyState>;
  }
  return (
    <AuthForm mode="register">
      <p className="text-sm text-muted">注册后需要在设置里填写自己的模型 Key，费用由你自己承担。</p>
    </AuthForm>
  );
}
