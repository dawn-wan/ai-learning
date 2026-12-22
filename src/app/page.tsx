import { EmptyState, PageHeader } from "@/components/ui";

export default function Home() {
  return (
    <>
      <PageHeader title="今日任务" />
      <EmptyState title="还没有学习目标">功能正在按步骤开发中。</EmptyState>
    </>
  );
}
