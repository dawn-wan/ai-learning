import { Pool } from "pg";
import { runMigrations } from "./db/migrate";

/** 集成测试开始前：重建测试库并执行全部迁移，顺带验证「从空库能建好」。 */
export async function setup() {
  const raw = process.env.TEST_DATABASE_URL;
  if (!raw) throw new Error("缺少 TEST_DATABASE_URL，请参考 .env.example");
  const url = new URL(raw);
  const name = url.pathname.slice(1);
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(`测试会清空数据库，库名必须以 _test 结尾，当前是 ${name}`);
  }
  const admin = new URL(raw);
  admin.pathname = "/postgres";
  const pool = new Pool({ connectionString: admin.toString(), max: 1 });
  await pool.query(`drop database if exists ${name} with (force)`);
  await pool.query(`create database ${name}`);
  await pool.end();
  await runMigrations(raw);
}
