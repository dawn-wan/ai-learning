"use client";

import {
  BookX,
  CalendarCheck,
  ChartColumn,
  ClipboardList,
  ScanSearch,
  Settings,
  Target,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "./ui";

const items = [
  { href: "/", label: "今日", icon: CalendarCheck, match: ["/lessons", "/practice"] },
  { href: "/goals", label: "目标", icon: Target, match: [] },
  { href: "/asks", label: "解题", icon: ScanSearch, match: [] },
  { href: "/mistakes", label: "错题本", icon: BookX, match: [] },
  { href: "/exams", label: "模考", icon: ClipboardList, match: [] },
  { href: "/analysis", label: "分析", icon: ChartColumn, match: [] },
  { href: "/settings/models", label: "设置", icon: Settings, match: ["/settings"] },
];

export function Nav({ admin }: { admin: boolean }) {
  const path = usePathname();
  return (
    <nav
      aria-label="主导航"
      className="print:hidden fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface md:sticky md:inset-auto md:top-0 md:h-dvh md:w-48 md:shrink-0 md:border-t-0 md:border-r"
    >
      <p className="hidden px-5 pt-6 pb-4 font-semibold md:block">AI 学习平台</p>
      <ul className="flex md:flex-col md:gap-1 md:px-3">
        {items.map(({ href: page, label, icon: Icon, match }) => {
          const href = page.startsWith("/settings") && !admin ? "/settings/account" : page;
          const active =
            (href === "/" ? path === "/" : path.startsWith(href)) ||
            match.some((m) => path.startsWith(m));
          return (
            <li key={page} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-1 text-xs md:min-h-10 md:flex-row md:justify-start md:gap-3 md:rounded-lg md:px-3 md:text-sm",
                  active
                    ? "text-accent md:bg-accent-soft md:font-medium"
                    : "text-muted hover:text-fg",
                )}
              >
                <Icon aria-hidden className="size-5 md:size-4" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
