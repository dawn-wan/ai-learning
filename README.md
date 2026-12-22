# AI 学习平台

输入学习目标，由大模型生成课程和习题，根据作答分析薄弱点并持续强化。

设计文档、开发计划和进度在 `C:\workProject\docs\ai-learning`。

## 启动

需要 Node 24（版本见 `.nvmrc`）。下面的脚本只切换当前终端，不影响全局版本。

```powershell
. .\scripts\use-node.ps1
npm install
npm run dev
```

打开 http://localhost:3000 。

## 命令

| 命令                 | 作用                             |
| -------------------- | -------------------------------- |
| `npm run dev`        | 开发模式                         |
| `npm run build`      | 构建                             |
| `npm start`          | 运行构建结果                     |
| `npm run check`      | 格式、代码、类型检查和单测一起跑 |
| `npm run test:watch` | 单测监听模式                     |
| `npm run format`     | 自动格式化                       |

## 目录

- `src/app`：页面和接口
- `src/core`：纯算法，不碰数据库和网络
- `src/llm`（S05 加入）：模型调用的唯一入口
- `src/db`（S02 加入）：表定义和迁移
