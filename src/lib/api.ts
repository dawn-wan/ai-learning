import { z } from "zod";
import { getCurrentUserId } from "./current-user";
import { AppError } from "./errors";

z.config(z.locales.zhCN());

type Ctx<B, P> = { userId: string; body: B; params: P; req: Request };

/**
 * 接口统一外壳：校验来源、校验入参、取当前用户、把错误转成可读的 JSON。
 * 服务没有登录，只监听本机，因此必须拦住其他网站借浏览器发来的请求。
 */
export function api<P = Record<string, never>, S extends z.ZodType = z.ZodUndefined>(
  schema: S | null,
  fn: (ctx: Ctx<z.infer<S>, P>) => Promise<unknown>,
) {
  return async (req: Request, ctx: { params: Promise<P> }): Promise<Response> => {
    try {
      assertLocalRequest(req);
      let body: unknown;
      if (schema) {
        const parsed = schema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
          throw new AppError(
            parsed.error.issues.map((i) => i.message).join("；"),
            422,
            "invalid_input",
          );
        }
        body = parsed.data;
      }
      const userId = await getCurrentUserId();
      const result = await fn({
        userId,
        body: body as z.infer<S>,
        params: await ctx.params,
        req,
      });
      return result instanceof Response ? result : Response.json(result ?? { ok: true });
    } catch (e) {
      if (e instanceof AppError) {
        return Response.json({ error: e.message, code: e.code }, { status: e.status });
      }
      console.error(e);
      return Response.json({ error: "服务器内部错误，请查看终端日志" }, { status: 500 });
    }
  };
}

export function assertLocalRequest(req: Request) {
  const host = req.headers.get("host") ?? "";
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) {
    throw new AppError("只允许从本机访问", 403, "forbidden");
  }
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== host) {
    throw new AppError("不允许跨站请求", 403, "forbidden");
  }
}
