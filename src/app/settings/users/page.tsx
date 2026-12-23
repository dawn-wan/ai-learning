import type { Metadata } from "next";
import { listUserStats } from "@/features/admin/service";
import { UserAdmin } from "@/features/admin/user-admin";
import { registrationOpen } from "@/features/auth/service";
import { requireAdmin } from "@/lib/current-user";

export const metadata: Metadata = { title: "用户" };

export default async function UsersPage() {
  const me = await requireAdmin();
  const [list, open] = await Promise.all([listUserStats(me.id), registrationOpen()]);
  return <UserAdmin me={me.id} list={list} open={open} />;
}
