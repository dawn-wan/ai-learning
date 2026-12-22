import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { DEFAULT_USER_ID } from "./default-user";
import { users } from "./schema";

/** 建扩展、执行迁移、写入默认用户。可重复执行。 */
export async function runMigrations(url: string) {
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await pool.query("create extension if not exists vector");
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(users).values({ id: DEFAULT_USER_ID, name: "我" }).onConflictDoNothing();
  } finally {
    await pool.end();
  }
}
