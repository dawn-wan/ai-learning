export const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

/** 浏览器直接访问的站内地址。Link 和 Next.js 路由会自行添加前缀。 */
export const appPath = (path: string) => (path === "/" && basePath ? basePath : basePath + path);

export function routePath(pathname: string): string {
  if (pathname === basePath) return "/";
  return basePath && pathname.startsWith(`${basePath}/`)
    ? pathname.slice(basePath.length)
    : pathname;
}
