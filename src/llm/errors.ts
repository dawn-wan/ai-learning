import { AppError } from "@/lib/errors";

export type LlmErrorKind =
  | "no_model"
  | "budget"
  | "auth"
  | "not_found"
  | "bad_request"
  | "rate_limit"
  | "network"
  | "timeout"
  | "invalid_output"
  | "bad_response"
  | "provider";

const RETRYABLE: LlmErrorKind[] = ["rate_limit", "network", "timeout", "provider"];

export class LlmError extends AppError {
  constructor(
    readonly kind: LlmErrorKind,
    message: string,
    readonly detail?: string,
  ) {
    super(message, kind === "budget" || kind === "no_model" ? 409 : 502, `llm_${kind}`);
    this.name = "LlmError";
  }
  get retryable() {
    return RETRYABLE.includes(this.kind);
  }
}

/** 把各家 SDK 抛出的错误归类，并换成用户看得懂的说明。 */
export function toLlmError(e: unknown): LlmError {
  if (e instanceof LlmError) return e;
  const err = e as {
    name?: string;
    message?: string;
    statusCode?: number;
    code?: string;
    cause?: { code?: string; message?: string };
  };
  const detail = redact(err.message ?? String(e)).slice(0, 500);
  const code = err.cause?.code ?? err.code;
  const status = err.statusCode;
  if (status === 401 || status === 403) {
    return new LlmError("auth", "模型厂商拒绝了请求：Key 无效，或没有使用该模型的权限", detail);
  }
  if (status === 404) {
    return new LlmError("not_found", "找不到该模型：请检查模型 ID 和接口地址", detail);
  }
  if (status === 402) return new LlmError("auth", "模型厂商账户余额不足", detail);
  if (status === 429) return new LlmError("rate_limit", "模型厂商限流，请稍后再试", detail);
  if (status === 400 || status === 422) {
    return new LlmError("bad_request", `模型厂商不接受这个请求：${detail.slice(0, 160)}`, detail);
  }
  if (
    err.name === "TimeoutError" ||
    err.name === "AbortError" ||
    code === "UND_ERR_HEADERS_TIMEOUT"
  ) {
    return new LlmError("timeout", "模型响应超时", detail);
  }
  // 重试也是同样的格式，直接换备用模型
  if (err.name === "AI_JSONParseError" || err.name === "AI_TypeValidationError") {
    return new LlmError("bad_response", "模型服务返回的格式无法识别，可能不兼容所选的协议", detail);
  }
  if (code && /^(ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|UND_ERR)/.test(code)) {
    return new LlmError("network", "连不上模型服务：请检查接口地址和网络", detail);
  }
  if (/fetch failed|cannot connect/i.test(detail)) {
    return new LlmError("network", "连不上模型服务：请检查接口地址和网络", detail);
  }
  return new LlmError("provider", "模型服务返回了错误", detail);
}

/** 报错和日志里去掉疑似 Key 的内容。 */
export function redact(text: string): string {
  return text
    .replace(/\b(sk|ak|pk|AIza)[-_A-Za-z0-9]{8,}/g, "***")
    .replace(/(bearer\s+)[^\s"']+/gi, "$1***")
    .replace(/([?&]key=)[^&\s"']+/gi, "$1***");
}
