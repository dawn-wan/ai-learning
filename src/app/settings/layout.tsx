import { SettingsTabs } from "@/features/llm-settings/tabs";

export default function SettingsLayout({ children }: LayoutProps<"/settings">) {
  return (
    <>
      <SettingsTabs />
      {children}
    </>
  );
}
