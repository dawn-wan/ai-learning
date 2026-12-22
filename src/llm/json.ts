/** 以 b f n r t u 开头、会被误当成 JSON 转义的常见 LaTeX 命令。 */
const LATEX = new Set(
  (
    "bar begin beta because between bf big Big bigcap bigcup binom bmod boldsymbol bot bullet " +
    "flat forall frac frown " +
    "nabla natural ne nearrow neg neq ngeq ni nleq nmid not notin nparallel nsubseteq nu nwarrow " +
    "rangle rbrace rceil Re rfloor rho right rightarrow rightleftharpoons rm " +
    "tan tanh tau tbinom text textbf textit tfrac therefore theta tilde times to top triangle " +
    "triangleq twoheadrightarrow " +
    "underbrace underline underset uparrow upsilon uplus"
  ).split(" "),
);

/**
 * 模型常在 JSON 字符串里写单反斜杠的 LaTeX。`\alpha` 会让解析失败，而 `\frac`
 * 更糟：能解析成功，却变成「换页符 + rac」。解析前把这类反斜杠补成两个。
 */
export function fixLatexEscapes(json: string): string {
  return json.replace(
    /\\(\\|["/]|u[0-9a-fA-F]{4}|[a-zA-Z]+|[\s\S])/g,
    (whole: string, rest: string) => {
      if (rest === "\\" || rest === '"' || rest === "/" || /^u[0-9a-fA-F]{4}$/.test(rest)) {
        return whole;
      }
      if (!/^[a-zA-Z]/.test(rest)) return `\\\\${rest}`;
      if (LATEX.has(rest)) return `\\\\${rest}`;
      return "bfnrt".includes(rest[0]) ? whole : `\\\\${rest}`;
    },
  );
}

/** 从模型回复中取出 JSON。允许外面包着代码块或前后有说明文字。 */
export function parseModelJson(text: string): unknown {
  const fenced = text.match(/^\s*```(?:json)?\s*\n([\s\S]*?)\n?```\s*$/);
  let body = (fenced ? fenced[1] : text).trim();
  if (!/^[[{]/.test(body)) {
    const start = body.search(/[[{]/);
    if (start < 0) throw new Error("回复中没有 JSON");
    body = body.slice(start);
  }
  const end = Math.max(body.lastIndexOf("}"), body.lastIndexOf("]"));
  if (end < 0) throw new Error("JSON 不完整，可能是输出被截断");
  return JSON.parse(fixLatexEscapes(body.slice(0, end + 1)));
}
