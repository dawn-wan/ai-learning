import { ComputeEngine, type Expression } from "@cortex-js/compute-engine";

let engine: ComputeEngine | undefined;
const ce = () => (engine ??= new ComputeEngine());

const REPLACEMENTS: [RegExp, string][] = [
  [/\$/g, ""],
  [/\\(?:left|right|displaystyle|,|;|!|quad|qquad)(?![a-zA-Z])/g, " "],
  [/\\(?:text|mathrm|mathbf|rm)\{([^{}]*)\}/g, "$1"],
  [/\\[dt]frac/g, "\\frac"],
  [/×|\\times(?![a-zA-Z])/g, "\\cdot "],
  [/÷/g, "/"],
  [/−|–/g, "-"],
  [/π/g, "\\pi "],
  [/∞/g, "\\infty "],
  [/≤|<=|\\leq(?![a-zA-Z])/g, "\\le "],
  [/≥|>=|\\geq(?![a-zA-Z])/g, "\\ge "],
  [/√\(([^()]*)\)|(?<!\\)sqrt\(([^()]*)\)/g, "\\sqrt{$1$2}"],
  [/√(\d+(?:\.\d+)?|[a-zA-Z])/g, "\\sqrt{$1}"],
  [/²/g, "^2"],
  [/³/g, "^3"],
  [/°/g, "^\\circ "],
  [/(?<!\\)%/g, "\\%"],
];

/** 统一全半角、公式外壳和常见符号，保留大小写。 */
export function normalizeAnswer(s: string): string {
  let t = s.normalize("NFKC").trim();
  // NFKC 会把 ² 变成 2，所以上标要在它之前处理
  if (/[²³]/.test(s)) t = s.replace(/²/g, "^2").replace(/³/g, "^3").normalize("NFKC").trim();
  for (const [from, to] of REPLACEMENTS) t = t.replace(from, to);
  return t
    .replace(/[。.;；,，、]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

const squeeze = (s: string) => s.replace(/\s+/g, "");

/** 去掉「x=」这样的前缀，返回变量名和剩余部分。 */
function splitAssignment(s: string): { name: string | null; value: string } {
  const m = /^([a-zA-Z](?:_\{?\w+\}?)?)\s*=\s*([^=]+)$/.exec(s);
  return m ? { name: m[1], value: m[2] } : { name: null, value: s };
}

/** 按最外层的分隔符切开，括号里的不算。 */
function splitTop(s: string, isSeparator: (c: string) => boolean): string[] {
  const parts = [""];
  let depth = 0;
  for (const c of s) {
    if ("([{".includes(c)) depth++;
    if (")]}".includes(c)) depth--;
    if (depth === 0 && isSeparator(c)) parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts.map((p) => p.trim());
}

/** 只有看起来像数学式子的才交给计算引擎，否则单词会被当成字母相乘。 */
function looksLikeMath(s: string): boolean {
  const rest = s.replace(/\\[a-zA-Z]+/g, "");
  if (/[^\x20-\x7e]/.test(rest) || /[a-zA-Z]{4,}/.test(rest)) return false;
  return /[\d+*/^=<>\\-]/.test(s) || /^[a-zA-Z]$/.test(s);
}

const SAMPLES = [0.7312, 1.9137, 3.3719, -1.2741, 5.1873, -2.6617];

function evaluate(e: Expression, names: readonly string[], i: number) {
  const values = Object.fromEntries(
    names.map((n, k) => [n, SAMPLES[(i + k * 2) % SAMPLES.length] + k * 0.317]),
  );
  const v = e.subs(values).N();
  const re = v.re;
  const im = v.im;
  return Number.isFinite(re) && Number.isFinite(im) ? { re, im } : null;
}

/** 两个式子的值是否相同。true / false 是确定的结论，null 表示判断不了。 */
function sameExpression(a: string, b: string): boolean | null {
  if (!looksLikeMath(a) || !looksLikeMath(b)) return null;
  // 含有关系符号的（不等式、方程）只接受引擎明确的「相等」
  const relational = /[=<>]|\\(?:le|ge|ne)(?![a-zA-Z])/.test(a + b);
  try {
    const x = ce().parse(a);
    const y = ce().parse(b);
    if (!x.isValid || !y.isValid) return null;
    if (relational) return x.isEqual(y) === true ? true : null;
    const names = [...x.unknowns].sort();
    if (names.join() !== [...y.unknowns].sort().join()) return null;
    let compared = 0;
    for (let i = 0; i < SAMPLES.length; i++) {
      const p = evaluate(x, names, i);
      const q = evaluate(y, names, i);
      if (!p || !q) continue;
      const scale = Math.max(1, Math.abs(p.re), Math.abs(p.im));
      if (Math.abs(p.re - q.re) > 1e-9 * scale || Math.abs(p.im - q.im) > 1e-9 * scale) {
        return false;
      }
      compared++;
      if (!names.length) return true;
    }
    return compared >= 3 ? true : null;
  } catch {
    return null;
  }
}

/** 多个结论合并：全对才对；有一个确定不同就是不同；否则无法判断。 */
function all(results: (boolean | null)[]): boolean | null {
  if (results.includes(false)) return false;
  return results.includes(null) ? null : true;
}

function compare(a: string, b: string): boolean | null {
  if (squeeze(a) === squeeze(b)) return true;
  // 千分位
  const plain = (s: string) => (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, "") : s);
  a = plain(a);
  b = plain(b);

  const p = splitAssignment(a);
  const q = splitAssignment(b);
  if (p.name || q.name) {
    if (p.name && q.name && p.name !== q.name) return null;
    return compare(p.value, q.value);
  }

  // 区间、坐标：括号形式和每个分量都要相同
  const bracket = /^([([])(.+)([)\]])$/;
  const m = bracket.exec(a);
  const n = bracket.exec(b);
  if (m && n) {
    const x = splitTop(m[2], (c) => c === ",");
    const y = splitTop(n[2], (c) => c === ",");
    if (x.length > 1 && x.length === y.length) {
      if (m[1] !== n[1] || m[3] !== n[3]) return false;
      return all(x.map((v, i) => compare(v, y[i])));
    }
  }

  // 「2 或 3」「x=2, x=3」「{2,3}」：不计顺序
  const items = (s: string) =>
    splitTop(
      s.replace(/^\\?\{(.+)\\?\}$/, "$1").replace(/或者?|和|、|;|\bor\b/g, ","),
      (c) => c === ",",
    )
      .filter(Boolean)
      .map((v) => splitAssignment(v).value);
  const x = items(a);
  const y = items(b);
  if (x.length > 1 || y.length > 1) {
    if (x.length !== y.length) return null;
    const left = [...y];
    for (const v of x) {
      const results = left.map((w) => compare(v, w));
      const i = results.indexOf(true);
      if (i < 0) return results.every((r) => r === false) ? false : null;
      left.splice(i, 1);
    }
    return true;
  }
  return sameExpression(a, b);
}

/**
 * 比较作答和标准答案。
 * true / false 是代码能确定的结论；null 表示需要交给模型判断。
 */
export function matchAnswer(expected: string, actual: string): boolean | null {
  const a = normalizeAnswer(expected);
  const b = normalizeAnswer(actual);
  if (!b) return false;
  // 单词忽略大小写；单个字母、化学式等保留大小写
  if (/^[a-zA-Z][a-zA-Z' -]{2,}$/.test(a) && a.toLowerCase() === b.toLowerCase()) return true;
  return compare(a, b);
}
