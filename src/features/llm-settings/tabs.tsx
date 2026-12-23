"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui";

const tabs = [
  { href: "/settings/models", label: "模型" },
  { href: "/settings/usage", label: "用量和预算" },
  { href: "/settings/users", label: "用户" },
  { href: "/settings/account", label: "账号" },
];

export function SettingsTabs() {
  const path = usePathname();
  return (
    <nav aria-label="设置" className="mb-6 flex gap-1 border-b border-line">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={path.startsWith(t.href) ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-4 py-2 text-sm",
            path.startsWith(t.href)
              ? "border-accent font-medium text-accent"
              : "border-transparent text-muted hover:text-fg",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
