import { z } from "zod";
import type { CurrentUser } from "@/features/auth/service";
import { getCurrentUser } from "./current-user";
import { appUrl } from "./env";
import { AppError } from "./errors";
import { rateLimit } from "./rate-limit";

z.config(z.locales.zhCN());

/** model：会调用模型，限流更严。admin：只有管理员可以用 */
type Options = { model?: boolean; admin?: boolean };
type Handler<P> = (req: Request, ctx: { params: Promise<P> }) => Promise<Response>;
type PublicCtx<B, P> = { body: B; params: P; req: Request };
type Ctx<B, P> = PublicCtx<B, P> & { userId: string };

const MINUTE = 60_000;
/** 每个用户每分钟的请求数 */
export const LIMITS = { all: 600, model: 40 };

/**
 * 接口统一外壳：校验来源和登录、限流、校验入参、把错误转成可读的 JSON。
 * 会调用模型的接口加 model: true；只给管理员用的加 admin: true。
 */
export function api<P = Record<string, never>, S extends z.ZodType = z.ZodUndefined>(
  schema: S | null,
  fn: (ctx: Ctx<z.infer<S>, P>) => Promise<unknown>,
  opts: Options = {},
): Handler<P> {
  return handle(schema, true, opts, (ctx, user) => fn({ ...ctx, userId: user!.id }));
}

/** 不需要登录的接口，只用于登录、注册和退出。 */
export function publicApi<S extends z.ZodType = z.ZodUndefined>(
  schema: S | null,
  fn: (ctx: PublicCtx<z.infer<S>, Record<string, never>>) => Promise<unknown>,
): Handler<Record<string, never>> {
  return handle(schema, false, {}, fn);
}

function handle<P, S extends z.ZodType>(
  schema: S | null,
  needLogin: boolean,
  opts: Options,
  fn: (ctx: PublicCtx<z.infer<S>, P>, user: CurrentUser | null) => Promise<unknown>,
): Handler<P> {
  return async (req, ctx) => {
    try {
      assertTrustedRequest(req);
      const user = needLogin ? await getCurrentUser() : null;
      if (needLogin) {
        if (!user) throw new AppError("请先登录", 401, "unauthenticated");
        if (opts.admin && user.role !== "admin") {
          throw new AppError("只有管理员可以操作", 403, "forbidden");
        }
        rateLimit(`all:${user.id}`, LIMITS.all, MINUTE);
        if (opts.model) rateLimit(`model:${user.id}`, LIMITS.model, MINUTE);
      }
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
      const result = await fn({ body: body as z.infer<S>, params: await ctx.params, req }, user);
      return result instanceof Response ? result : Response.json(result ?? { ok: true });
    } catch (e) {
      if (e instanceof AppError) {
        return Response.json({ error: e.message, code: e.code }, { status: e.status });
      }
      // 地址里的 id 不是合法 UUID
      if ((e as { cause?: { code?: string } }).cause?.code === "22P02") {
        return Response.json({ error: "内容不存在", code: "not_found" }, { status: 404 });
      }
      console.error(e);
      return Response.json({ error: "服务器内部错误，请查看终端日志" }, { status: 500 });
    }
  };
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export function assertLocalHost(req: Request) {
  if (!LOCAL_HOST.test(req.headers.get("host") ?? "")) {
    throw new AppError("只允许从本机访问", 403, "forbidden");
  }
}

/** 只接受本机和 APP_URL 的地址，并拦住其他网站借浏览器发来的请求。 */
export function assertTrustedRequest(req: Request) {
  const host = req.headers.get("host") ?? "";
  if (host !== appUrl()?.host) assertLocalHost(req);
  const origin = req.headers.get("origin");
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== host)) {
    throw new AppError("不允许跨站请求", 403, "forbidden");
  }
}
