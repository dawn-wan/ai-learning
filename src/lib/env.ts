import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string("缺少 DATABASE_URL，请参考 .env.example").min(1),
  APP_SECRET: z.string("缺少 APP_SECRET，请参考 .env.example").min(32, "APP_SECRET 至少 32 个字符"),
  APP_URL: z.url({ protocol: /^https?$/, error: "APP_URL 不是有效的网址" }).optional(),
});

let cached: z.infer<typeof schema> | undefined;

/** 读取并校验环境变量。延迟执行，构建时不要求变量存在。 */
export function env() {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`环境变量有误：${parsed.error.issues.map((i) => i.message).join("；")}`);
    }
    cached = parsed.data;
  }
  return cached;
}

/** 通过反向代理对外提供服务时的网址。没有设置时只允许从本机访问。 */
export const appUrl = () => (env().APP_URL ? new URL(env().APP_URL!) : null);
