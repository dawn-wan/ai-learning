/** 登录后要回到的地址。只接受站内路径，防止被带到别的网站。 */
export function localPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return "/";
  const base = "http://local.invalid";
  try {
    const url = new URL(value, base);
    // 「/.//其他网站」整理后会变成以 // 开头，浏览器会当成别的网站
    if (url.origin !== base || url.pathname.startsWith("//")) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}
