import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI 学习平台",
  description: "输入目标，学习、练习，并针对薄弱点持续强化",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
