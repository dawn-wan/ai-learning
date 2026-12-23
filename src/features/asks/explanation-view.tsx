import { MathMarkdown } from "@/components/math-markdown";
import { Badge, ButtonLink, Card, Notice } from "@/components/ui";
import type { AskCheck } from "@/db/schema";
import { TutorButton } from "@/features/tutor/tutor-panel";
import type { Explanation } from "@/llm/tasks/explain";
import { HELP_TEXT } from "@/llm/tasks/safety";

/** 一道题的解答。每一步都可以单独追问。 */
export function ExplanationView({
  id,
  explanation: e,
  check,
}: {
  id: string;
  explanation: Explanation;
  check: AskCheck | null;
}) {
  // 旧记录没有 concern
  if (e.reject) {
    return (
      <Notice tone="warn">
        <p>
          {e.concern === "crisis"
            ? HELP_TEXT
            : e.concern === "unsafe"
              ? "这个内容可能被用来伤害人或违法，不能解答。想了解相关的原理、危害或防护，可以换一种问法。"
              : "这看起来不是学习问题。这里只解答题目和学习中的疑问，请换成要问的题目。"}
        </p>
        <ButtonLink href="/asks" variant="secondary" className="mt-3 text-fg">
          重新输入
        </ButtonLink>
      </Notice>
    );
  }
  const context = { askId: id };
  return (
    <div className="flex flex-col gap-4" data-testid="explanation">
      {e.concern === "crisis" && <Notice tone="warn">{HELP_TEXT}</Notice>}
      {e.problem && (
        <Notice tone="warn">
          <p className="font-medium">题目可能不完整</p>
          <MathMarkdown>{e.problem}</MathMarkdown>
        </Notice>
      )}
      {check?.result === "differ" && (
        <Notice tone="warn">
          <p className="font-medium">请谨慎参考</p>
          <p>AI 又独立解了一次，结果和下面的答案对不上，其中一个可能有错。另一次的结果：</p>
          <MathMarkdown>{check.other}</MathMarkdown>
        </Notice>
      )}
      <Card className="flex flex-col gap-5">
        {e.points.length > 0 && (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">考查</span>
            {e.points.map((p) => (
              <Badge key={p}>{p}</Badge>
            ))}
          </p>
        )}
        {e.approach && (
          <section>
            <h2 className="mb-1 font-semibold">思路</h2>
            <MathMarkdown>{e.approach}</MathMarkdown>
          </section>
        )}
        {e.steps.length > 0 && (
          <section>
            <h2 className="mb-1 font-semibold">讲解</h2>
            <ol className="divide-y divide-line">
              {e.steps.map((s, i) => (
                <li key={i} className="py-3">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-medium">
                      {i + 1}. {s.title}
                    </h3>
                    <TutorButton
                      className="shrink-0 text-sm text-muted"
                      target={{
                        context,
                        focus: { blockId: String(i), label: `第 ${i + 1} 步 ${s.title}` },
                      }}
                    >
                      问这一步
                    </TutorButton>
                  </div>
                  <MathMarkdown>{s.content}</MathMarkdown>
                </li>
              ))}
            </ol>
          </section>
        )}
        {e.answer && (
          <section className="rounded-lg bg-good-soft px-4 py-3">
            <h2 className="flex flex-wrap items-center gap-2 font-semibold">
              {e.open ? "小结" : "答案"}
              {check?.result === "agree" && <Badge tone="good">两次独立解题结果一致</Badge>}
            </h2>
            <MathMarkdown>{e.answer}</MathMarkdown>
          </section>
        )}
        {e.feedback && (
          <section>
            <h2 className="mb-1 font-semibold">你的作答和疑问</h2>
            <MathMarkdown>{e.feedback}</MathMarkdown>
          </section>
        )}
        {e.pitfalls.length > 0 && (
          <section>
            <h2 className="mb-1 font-semibold">容易错的地方</h2>
            <ul className="list-disc pl-5">
              {e.pitfalls.map((p) => (
                <li key={p}>
                  <MathMarkdown>{p}</MathMarkdown>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Card>
      <div className="flex flex-wrap items-center gap-3">
        <TutorButton variant="primary" target={{ context }}>
          还有不懂的，问老师
        </TutorButton>
        <span className="text-xs text-muted">
          只回答和学习有关的问题。AI 可能出错，请自己核对。
        </span>
      </div>
    </div>
  );
}
