import { notFound } from "next/navigation";
import { MathMarkdown } from "@/components/math-markdown";
import { Badge, Button, Card, EmptyState, Loading, Notice, PageHeader } from "@/components/ui";

const sample = String.raw`
分式 $\frac{a+b}{c}$，积分 \(\int_0^1 x^2\,dx = \frac13\)。

\[ A = \begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix} \]

错误公式不影响页面：$\frac{1}{$ 后面的文字照常显示。

| 列 | 值 |
|---|---|
| 甲 | 1 |

~~~mermaid
flowchart LR
  A[学习] --> B[做题] --> C[强化]
~~~

~~~mermaid
flowchart 这不是合法的图 -->
~~~

<script>window.__xss = 1</script><img src=x onerror="window.__xss = 2">

[危险链接](javascript:window.__xss=3)
`;

/** 组件演示页，只在开发模式可见。 */
export default function DevPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="组件演示" description="仅开发模式可见" />
      <Card>
        <MathMarkdown>{sample}</MathMarkdown>
      </Card>
      <Card className="flex flex-wrap items-center gap-3">
        <Button>主要</Button>
        <Button variant="secondary">次要</Button>
        <Button variant="ghost">文字</Button>
        <Button variant="danger">危险</Button>
        <Button disabled>禁用</Button>
        <Badge>中性</Badge>
        <Badge tone="good">已掌握</Badge>
        <Badge tone="warn">需复习</Badge>
        <Badge tone="bad">薄弱</Badge>
      </Card>
      <Notice tone="warn">提示信息</Notice>
      <Loading />
      <EmptyState title="没有内容">空状态说明文字</EmptyState>
    </div>
  );
}
