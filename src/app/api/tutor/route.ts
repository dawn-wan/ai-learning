import { ask, askInput, getTutor, tutorContext } from "@/features/tutor/service";
import { api } from "@/lib/api";
import { AppError } from "@/lib/errors";

export const GET = api(null, async ({ userId, req }) => {
  const query = tutorContext.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!query.success) throw new AppError("缺少课程或题目");
  return getTutor(userId, query.data);
});

/** 开始回答之前的错误返回 JSON；之后逐段返回纯文本，中途出错时连接会断开。 */
export const POST = api(
  askInput,
  async ({ userId, body, req }) => {
    const stop = new AbortController();
    const answer = await ask(userId, body, AbortSignal.any([stop.signal, req.signal]));
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const r = await answer.next();
          if (r.done) controller.close();
          else controller.enqueue(encoder.encode(r.value));
        } catch (e) {
          controller.error(e);
        }
      },
      async cancel() {
        stop.abort();
        await answer.return().catch(() => {});
      },
    });
    return new Response(stream, {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  },
  { model: true },
);
