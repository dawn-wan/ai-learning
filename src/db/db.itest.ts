import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, getDb } from "@/db";
import { DEFAULT_USER_ID } from "@/db/default-user";
import { users } from "@/db/schema";
import { getCurrentUserId } from "@/lib/current-user";
import { runMigrations } from "@/db/migrate";

afterAll(closeDb);

describe("数据库", () => {
  it("迁移后有默认用户，并且就是当前用户", async () => {
    const rows = await getDb()
      .select()
      .from(users)
      .where(eq(users.id, await getCurrentUserId()));
    expect(rows).toHaveLength(1);
    expect(rows[0].timezone).toBe("Asia/Shanghai");
  });

  it("重复迁移不报错，也不产生第二个默认用户", async () => {
    await runMigrations(process.env.DATABASE_URL!);
    const rows = await getDb().select().from(users).where(eq(users.id, DEFAULT_USER_ID));
    expect(rows).toHaveLength(1);
  });

  it("pgvector 可用", async () => {
    const r = await getDb().execute<{ d: number }>(
      sql`select '[1,0]'::vector <=> '[0,1]'::vector as d`,
    );
    expect(Number(r.rows[0].d)).toBeCloseTo(1);
  });
});
