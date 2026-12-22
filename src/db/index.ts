import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/lib/env";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
/** 事务内外都能用的类型，服务函数的 db 参数用它。 */
export type Tx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

// 开发模式热更新会重复加载模块，连接池挂到 globalThis 上避免越开越多
const store = globalThis as unknown as { __pool?: Pool; __db?: Db };

export function getPool(): Pool {
  store.__pool ??= new Pool({ connectionString: env().DATABASE_URL, max: 10 });
  return store.__pool;
}

export function getDb(): Db {
  store.__db ??= drizzle(getPool(), { schema });
  return store.__db;
}

export async function closeDb() {
  await store.__pool?.end();
  store.__pool = undefined;
  store.__db = undefined;
}

export { schema };
