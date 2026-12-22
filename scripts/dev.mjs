// 同时启动网站和后台任务进程，任意一个退出就一起结束。
import { spawn } from "node:child_process";

const [mode = "dev", port = "3000"] = process.argv.slice(2);
const node = process.execPath;
const next = "node_modules/next/dist/bin/next";
const tsx = "node_modules/tsx/dist/cli.mjs";
const envFile = process.env.DATABASE_URL ? [] : ["--env-file=.env"];

const children = [
  spawn(node, [next, mode, "-H", "127.0.0.1", "-p", port], { stdio: "inherit" }),
  spawn(node, [tsx, ...(mode === "dev" ? ["watch"] : []), ...envFile, "src/worker/main.ts"], {
    stdio: ["ignore", "inherit", "inherit"],
  }),
];
const stop = (code = 0) => {
  for (const c of children) c.kill();
  process.exit(code);
};
for (const c of children) c.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
