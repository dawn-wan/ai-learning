import type { GenerateRequest, GenerateResult, TextStream } from "./types";

type Handler = (input: unknown, req: GenerateRequest) => unknown;
const overrides = new Map<string, Handler>();

/** 测试用：替换某个提示词的回答。可以返回对象、原始字符串，或抛错。 */
export function setMock(promptName: string, handler: Handler | null) {
  if (handler) overrides.set(promptName, handler);
  else overrides.delete(promptName);
}

export function clearMocks() {
  overrides.clear();
}

export async function generateWithMock(req: GenerateRequest): Promise<GenerateResult> {
  let answer: unknown = "OK";
  if (req.origin) {
    const { def, input } = req.origin;
    const handler = overrides.get(def.name);
    answer = handler ? await handler(input, req) : def.mock(input);
  }
  const text = typeof answer === "string" ? answer : JSON.stringify(answer);
  const promptLength =
    req.instructions.length + req.messages.reduce((n, m) => n + m.content.length, 0);
  return {
    text,
    tokensIn: Math.ceil(promptLength / 2),
    tokensOut: Math.ceil(text.length / 2),
  };
}

/** 把固定回答拆成小段，模拟逐字输出。 */
export async function* streamWithMock(req: GenerateRequest, signal?: AbortSignal): TextStream {
  const { text, ...usage } = await generateWithMock(req);
  for (const part of text.match(/[\s\S]{1,12}/g) ?? []) {
    signal?.throwIfAborted();
    yield part;
    await new Promise((r) => setTimeout(r, 5));
  }
  return usage;
}
