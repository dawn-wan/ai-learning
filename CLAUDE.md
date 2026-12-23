# AI 学习平台

@AGENTS.md

## 开工前

1. 读 `C:\workProject\docs\ai-learning\PROGRESS.md`，确认当前步骤。
   第一次接触本项目先读同目录 `架构说明.md`。
2. 读同目录 `开发计划.md` 里的该步骤，以及 `设计文档.md` 的对应章节。
3. 一次只做一步。不属于本步的想法记到 PROGRESS 的「待办与想法」。

`docs/` 里的架构说明和设计文档是公开副本，原件在上面的目录。改了原件要同步过来，并去掉指向进度、开发计划的链接和本机路径。仓库是公开的，不要提交密钥、个人和公司信息。

收工时：`npm run check` 通过 → 按步骤的「验收」逐项验证 → 提交 Git（以步骤号开头，如 `S05: ...`）→ 更新 PROGRESS。日志只写实际跑过的验证。

## 架构约束（必须遵守）

1. **所有模型调用只走 LLM 网关**（`src/llm`），业务代码不直接引用厂商 SDK。
2. **算法层是纯函数**（`src/core`），不碰数据库和网络，必须有单测。
3. **超过约 10 秒的生成放后台任务**，页面显示进度；答疑对话直接流式返回。

4. **推导数据可重放**：掌握度、强化阶段、复习卡、考试报告的数字都由作答和事件记录算出，不直接改结果。
   模考没交卷前，作答只存在 `practice_sessions.drafts`，不能通过练习的接口读到题目答案。
5. **改提示词要升 `version`**，并用 `npm run eval -- 任务名` 比较前后合格率（会产生费用，先征得用户同意）。

6. **接口都用 `api()`**，会调用模型的加 `{ model: true }`，只给管理员用的加 `{ admin: true }`（页面用 `requireAdmin()`）；按 id 查询必须带 `userId`，别人的数据返回 404。新增接口要在 `src/app/isolation.itest.ts` 登记。
   模型、路由和预算只存管理员的，读取时先用 `configOwner()` 换成配置所属的用户。
   用户输入的目标、大纲和资料，生成内容之前要先过 `src/features/goals/safety.ts`；新写的内容生成提示词要带 `SAFETY_RULE`。
7. **用户填的网址只能用 `src/lib/public-fetch.ts` 访问**。
8. **`src/ocr/engine.ts` 只能被 worker 引用**，被网页端引用会构建失败。
9. **查询字段里写子查询时用 `${表}.id`**，不要用 `${表.id}`：单表查询会去掉表名，`id` 会指向子查询里的表，而且不报错。

## 测试

- `*.test.ts` 单测；`*.itest.ts` 集成测试，用独立的测试库，需要 `npm run db:up`。
- `e2e/` 按 00 → 11 顺序共用一份数据，不能单独跑后面的文件。
- 测试一律用演示模型或 `setMock`，不调用真实模型。

## 环境

- Node 版本见 `.nvmrc`。本机全局是 v16，不要执行 `nvm use`（会影响其他项目）。
  - PowerShell：`. .\scripts\use-node.ps1`
  - Git Bash：`export PATH="$(cygpath "$NVM_HOME")/v$(cat .nvmrc):$PATH"`
- 服务只监听 `127.0.0.1`，对外访问走反向代理和 `APP_URL`。
- 不要提交 `.env`；新增环境变量时同步更新 `.env.example`。

## Git

- 提交身份是 `dawn-wan`，只在本仓库配置，不要改全局配置。
