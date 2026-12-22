import type { Metadata } from "next";
import "katex/dist/katex.min.css";
import "./globals.css";
import { Nav } from "@/components/nav";

export const metadata: Metadata = {
  title: { default: "AI 学习平台", template: "%s · AI 学习平台" },
  description: "输入目标，学习、练习，并针对薄弱点持续强化",
};

// 所有页面都读个人实时数据，不做静态预渲染
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" className="antialiased">
      <body className="min-h-dvh md:flex">
        <Nav />
        <main className="mx-auto w-full max-w-4xl min-w-0 flex-1 px-4 pt-6 pb-24 md:px-8 md:py-10">
          {children}
        </main>
      </body>
    </html>
  );
}
