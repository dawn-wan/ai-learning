import { runMigrations } from "../src/db/migrate";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("缺少 DATABASE_URL，请参考 .env.example");
await runMigrations(url);
console.log("数据库迁移完成");
