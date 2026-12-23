/**
 * 有的中转服务两条流式消息之间少了空行，会被当成一条而解析失败。
 * OpenAI 兼容协议里每行 data 都是完整的一条消息，所以在每行前补一个空行；多余的空行没有影响。
 */
export function splitDataLines(res: Response): Response {
  if (!res.body || !res.headers.get("content-type")?.includes("text/event-stream")) return res;
  let rest = "";
  const fix = (text: string) => text.replace(/^data:/gm, "\ndata:");
  const body = res.body.pipeThrough(new TextDecoderStream()).pipeThrough(
    new TransformStream<string, string>({
      transform(part, out) {
        rest += part;
        // 只处理完整的行，最后没收完的半行留到下次
        const end = rest.lastIndexOf("\n") + 1;
        if (end) out.enqueue(fix(rest.slice(0, end)));
        rest = rest.slice(end);
      },
      flush(out) {
        if (rest) out.enqueue(fix(rest));
      },
    }),
  );
  return new Response(body.pipeThrough(new TextEncoderStream()), {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
}
