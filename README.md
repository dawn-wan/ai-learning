# AI 学习平台

输入学习目标，由大模型生成课程和习题，根据作答分析薄弱点并持续强化。

设计文档、开发计划和进度在 `C:\workProject\docs\ai-learning`。

## 首次准备

需要 Node 24（版本见 `.nvmrc`）和 Docker Desktop。`use-node.ps1` 只切换当前终端，不影响全局版本。

1. 切换 Node 并安装依赖：

   ```powershell
   . .\scripts\use-node.ps1
   npm install
   ```

2. 把 `.env.example` 复制为 `.env`，按说明填写 `APP_SECRET`。
3. 启动数据库并建表：

   ```powershell
   npm run db:up
   npm run db:migrate
   ```

## 启动

```powershell
. .\scripts\use-node.ps1
npm run db:up
npm run dev
```

打开 http://localhost:3000 。`npm run dev` 会同时启动网页和后台任务进程，两个都要在，否则课程和题目不会生成。

第一次使用先到「设置 → 模型」：填写厂商和 Key，或启用演示模型（内容是固定样例，只用来体验流程）。

## 模拟考试

1. 在「模考」页让 AI 起草考试蓝图，对照考试的官方说明核对题型、题数、分值和时长，确认后才能使用。
2. 点「组卷并出题」。题库里不够的题会现出，会产生模型费用。
3. 开始后以服务器时间计时，刷新或断网不丢答案，到时自动交卷。自动交卷由后台任务进程完成。
4. 完成两次以上完整模考后显示预测分区间。

## 答疑

课程、做题、结果和错题本页面都有「问老师」。题目提交前只引导、不给答案，每问一次算一条提示；模考进行中不能用。

## 导出 PDF

在考试报告页点「导出试卷」，或在错题本点「导出」（只导出当前筛选的题）。选好是否附答案后点「打印或存为 PDF」，目标打印机选「另存为 PDF」。

## 命令

| 命令                  | 作用                                                             |
| --------------------- | ---------------------------------------------------------------- |
| `npm run dev`         | 开发模式（网页 + 后台任务）                                      |
| `npm run build`       | 构建                                                             |
| `npm start`           | 运行构建结果（网页 + 后台任务）                                  |
| `npm run check`       | 格式、代码、类型检查，单测和集成测试                             |
| `npm run test:e2e`    | 构建后用本机 Chrome 跑端到端测试                                 |
| `npm run eval`        | 用已配置的真实模型跑评测集，**会产生费用**；`-- 任务名` 只跑一个 |
| `npm run db:migrate`  | 执行数据库迁移                                                   |
| `npm run db:generate` | 改表定义后生成迁移                                               |
| `npm run db:reset`    | **删除全部数据**并重建数据库                                     |
| `npm run format`      | 自动格式化                                                       |

## 目录

- `src/app`：页面和接口
- `src/features`：按业务划分的服务和组件
- `src/core`：纯算法，不碰数据库和网络
- `src/llm`：模型调用的唯一入口，`tasks/` 是各任务的提示词
- `src/db`、`drizzle`：表定义和迁移
- `src/worker`：后台任务
- `e2e`：端到端测试
- `evals`：提示词评测集，结果存在 `evals/results`（不进 Git）
