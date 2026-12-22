"use client";

import { useEffect, useId, useState } from "react";

/** 渲染 Mermaid 图。语法有误时退回显示源码，不影响页面其他内容。 */
export function MermaidDiagram({ code }: { code: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [result, setResult] = useState<{ code: string; svg?: string; failed?: boolean }>();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          suppressErrorRendering: true,
          theme: dark ? "dark" : "neutral",
        });
        const { svg } = await mermaid.render(`m${id}`, code);
        if (alive) setResult({ code, svg });
      } catch {
        if (alive) setResult({ code, failed: true });
      }
    })();
    return () => {
      alive = false;
    };
  }, [code, id]);

  if (result?.code === code && result.svg) {
    return (
      <div
        className="overflow-x-auto [&_svg]:mx-auto"
        // securityLevel 为 strict 时，Mermaid 会对输出做清洗
        dangerouslySetInnerHTML={{ __html: result.svg }}
      />
    );
  }
  return (
    <div>
      {result?.failed && <p className="text-xs text-muted">图示无法渲染，以下是原始内容：</p>}
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}
