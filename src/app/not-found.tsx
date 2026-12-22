import { ButtonLink, EmptyState } from "@/components/ui";

export default function NotFound() {
  return (
    <EmptyState title="没有找到这个页面" action={<ButtonLink href="/">回到今日</ButtonLink>}>
      内容可能已被删除，或者链接有误。
    </EmptyState>
  );
}
