import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || "",
  // 页面几乎都是个人实时数据，不启用 Cache Components；根布局统一声明为动态渲染。
  // pg 等只在服务端运行的包不打进构建产物。
  serverExternalPackages: ["pg", "pg-boss", "unpdf"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
