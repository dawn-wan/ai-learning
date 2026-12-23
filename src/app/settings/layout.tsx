import { SettingsTabs } from "@/features/llm-settings/tabs";
import { requireUser } from "@/lib/current-user";

export default async function SettingsLayout({ children }: LayoutProps<"/settings">) {
  // 普通用户只有「账号」一页，不需要标签
  const admin = (await requireUser()).role === "admin";
  return (
    <>
      {admin && <SettingsTabs />}
      {children}
    </>
  );
}
