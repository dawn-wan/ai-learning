import { appPath, routePath } from "./app-path";

export function fetchApp(path: string, init?: RequestInit): Promise<Response> {
  return fetch(appPath(path), init);
}

/** 浏览器端调用本站接口，失败时抛出可直接展示的错误。 */
export function call<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  return send<T>(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** 上传一个文件。 */
export function upload<T = unknown>(path: string, file: Blob): Promise<T> {
  const body = new FormData();
  body.append("file", file);
  return send<T>(path, { method: "POST", body });
}

async function send<T>(path: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetchApp(path, init);
  } catch {
    throw new Error("连不上服务，请确认开发服务正在运行");
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && data?.code === "unauthenticated") toLogin();
  if (!res.ok) throw new Error(data?.error ?? `请求失败（${res.status}）`);
  return data as T;
}

/** 登录过期时去登录，登录后回到当前页面。 */
export function toLogin() {
  const { pathname, search } = window.location;
  openPage(`/login?next=${encodeURIComponent(routePath(pathname) + search)}`);
}

/** 整页打开。切换账号时必须用它，清掉内存里上一个账号的页面。 */
export function openPage(path: string) {
  window.location.assign(appPath(path));
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
