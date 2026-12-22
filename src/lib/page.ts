import { notFound } from "next/navigation";
import { AppError } from "./errors";

/** 页面加载数据时，把「不存在」转成 404 页面。 */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof AppError && e.status === 404) notFound();
    // 地址里的 id 不是合法 UUID
    if ((e as { cause?: { code?: string } }).cause?.code === "22P02") notFound();
    throw e;
  }
}
