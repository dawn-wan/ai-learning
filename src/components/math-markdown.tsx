import { isValidElement, type ReactElement } from "react";
import Markdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { normalizeMath } from "./markdown-text";
import { MermaidDiagram } from "./mermaid-diagram";
import { cn } from "./ui";

/**
 * 渲染模型或用户产生的 Markdown。
 * react-markdown 默认不解析原始 HTML，也会去掉 javascript: 链接，所以不要加 rehype-raw。
 */
export function MathMarkdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("prose-ai", className)}>
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]}
        components={{
          pre({ children }) {
            if (isValidElement(children)) {
              const { className, children: code } = (
                children as ReactElement<{ className?: string; children?: unknown }>
              ).props;
              if (className?.includes("language-mermaid")) {
                return <MermaidDiagram code={String(code).trim()} />;
              }
            }
            return <pre>{children}</pre>;
          },
          a({ href, children }) {
            return (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
          // 不加载外部图片，避免模型输出借图片地址带出数据
          img({ alt }) {
            return <span className="text-muted">[图片：{alt || "无说明"}]</span>;
          },
        }}
      >
        {normalizeMath(children)}
      </Markdown>
    </div>
  );
}
