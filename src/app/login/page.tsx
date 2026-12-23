import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/features/auth/auth-form";
import { needsSetup, registrationOpen } from "@/features/auth/service";
import { getCurrentUser } from "@/lib/current-user";
import { localPath } from "@/lib/local-path";

export const metadata: Metadata = { title: "登录" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const next = localPath((await searchParams).next);
  if (await getCurrentUser()) redirect(next);
  if (await needsSetup()) redirect("/setup");
  return (
    <>
      <AuthForm mode="login" next={next} />
      {(await registrationOpen()) && (
        <p className="mt-4 text-center text-sm text-muted">
          还没有账号？
          <Link href="/register" className="underline hover:text-accent">
            注册
          </Link>
        </p>
      )}
    </>
  );
}
