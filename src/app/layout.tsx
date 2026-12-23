import type { Metadata } from "next";
import "katex/dist/katex.min.css";
import "./globals.css";
import { Nav } from "@/components/nav";
import { Notice } from "@/components/ui";
import { TutorProvider } from "@/features/tutor/tutor-panel";
import { getLlmState } from "@/features/llm-settings/service";
import { getCurrentUser } from "@/lib/current-user";
import Link from "next/link";

export const metadata: Metadata = {
  title: { default: "AI 学习平台", template: "%s · AI 学习平台" },
  description: "输入目标，学习、练习，并针对薄弱点持续强化",
};

// 所有页面都读个人实时数据，不做静态预渲染
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const user = await getCurrentUser();
  if (!user) {
    // 登录、注册和设置账号。其他页面没有登录时会自己跳转
    return (
      <html lang="zh-CN" className="antialiased">
        <body className="min-h-dvh">
          <main className="mx-auto w-full max-w-sm px-4 py-16">
            <p className="mb-6 text-center font-semibold">AI 学习平台</p>
            {children}
          </main>
        </body>
      </html>
    );
  }
  const demo = (await getLlmState(user.id)) === "demo";
  return (
    <html lang="zh-CN" className="antialiased">
      <body className="min-h-dvh md:flex">
        <Nav admin={user.role === "admin"} />
        <main className="mx-auto w-full max-w-4xl min-w-0 flex-1 px-4 pt-6 pb-24 md:px-8 md:py-10 print:max-w-none print:p-0">
          {demo && (
            <div className="mb-6 print:hidden">
              <Notice tone="warn">
                正在使用演示模型：内容是固定样例，不能用来真正学习。
                {user.role === "admin" ? (
                  <Link href="/settings/models" className="ml-1 underline">
                    配置真实模型
                  </Link>
                ) : (
                  "请联系管理员配置真实模型。"
                )}
              </Notice>
            </div>
          )}
          <TutorProvider>{children}</TutorProvider>
        </main>
      </body>
    </html>
  );
}
