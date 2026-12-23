import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import { AUTH_FILE } from "./e2e/demo";

if (existsSync(".env")) process.loadEnvFile(".env");

/** 端到端测试用独立的数据库和端口，不影响日常使用的数据。运行前需要先 npm run build。 */
const url = process.env.DATABASE_URL!.replace(/\/[^/]+$/, "/ai_learning_e2e_test");
process.env.E2E_DATABASE_URL = url;

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3100",
    // 用本机已安装的 Chrome，不另外下载浏览器
    channel: "chrome",
    locale: "zh-CN",
    // 由 00-login 登录后保存
    storageState: AUTH_FILE,
    actionTimeout: 10_000,
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "node --import tsx e2e/reset-db.ts && node scripts/dev.mjs start 3100",
    url: "http://127.0.0.1:3100/login",
    env: { ...(process.env as Record<string, string>), DATABASE_URL: url, TEST_DATABASE_URL: url },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
