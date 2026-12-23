import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/features/auth/auth-form";
import { needsSetup } from "@/features/auth/service";

export const metadata: Metadata = { title: "设置账号" };

export default async function SetupPage() {
  if (!(await needsSetup())) redirect("/login");
  return (
    <AuthForm mode="setup">
      <p className="text-sm text-muted">
        第一次使用，请设置管理员的用户名和密码。已有的目标、课程、错题和模型设置都会保留在这个账号下。
      </p>
    </AuthForm>
  );
}
