# CharacterOS

本地优先的原创角色陪伴与 AI IM 智能体应用（Monorepo 单仓一体化架构），支持多端运行、私密对话、混合 RAG 知识检索、跨会话长期记忆、可确认工具调用、语音合成与可插拔大模型推理后端。

[![最新 Windows 安装包](https://img.shields.io/badge/Release-Windows%20NSIS%20Installer-blue)](https://github.com/qq2649007253-hash/CharacterOS/releases/latest)
[![版本](https://img.shields.io/badge/version-0.4.1-green)](#验证与基准)

## 核心技术亮点

- **Monorepo 单仓一体化**：`apps/web`（Next.js）+ `apps/desktop`（Electron Windows 安装包）+ `services/api`（独立 Node.js HTTP API + SQLite/DrizzleORM）+ `packages/contracts`（共享类型与 Zod 契约），并通过 `pnpm check:boundaries` 强制检查跨层导入边界。
- **可插拔推理后端（Ollama + OpenAI-compatible）**：服务端通过统一 `llmProvider` 封装，默认接入本机 Ollama（如 `qwen3.8:27b`），也可通过环境变量切换至任何 OpenAI 兼容服务（**vLLM、SGLang、MNN-Chat 服务模式、DashScope Qwen API** 等），流式输出统一具备断连 `AbortController` 取消、背压控制及完成标记校验（NDJSON / SSE）。
- **混合 RAG 与跨会话长期记忆**：支持文档自动分块、**向量余弦相似度 + 中文 n-gram 词法混合检索**（embedding 不可用时自动降级词法检索）；对话后自动提取用户偏好/关系/事件，按角色维度隔离防止人设串线。
- **Agent 可观测性与工具安全**：高风险本地写入工具需人工批准后执行；内置 `/debug` 运行轨迹调试页与角色评测接口（身份识别、资料落地、跨角色身份隔离）。
- **语音生成整合**：默认通过 `edge-tts` 桥接实现每角色独立声线与语速（并发限流、超时控制与独占播放防串音）；仓库保留本地 `Kokoro` TTS 实验脚本，历史迭代亦完成过 `MiniMax H3` 情感演绎实验。
- **多用户安全隔离与角色分享**：管理员/普通用户权限隔离、随机盐 `scrypt` 哈希、`HttpOnly` + `SameSite=Strict` 会话 Cookie、认证限流、参数化 SQLite 查询、防 SSRF；支持分享链接/JSON 导出角色配置（严格剥离聊天、记忆与知识库）。

## 架构概览

```mermaid
flowchart LR
  Web["apps/web (Next.js, :3100)"] -->|HTTP 同源转发| API["services/api (Node.js, :4318)"]
  Desktop["apps/desktop (Electron)"] --> Web
  Desktop --> API
  API --> Contracts["packages/contracts (Zod)"]
  API --> DB["SQLite + DrizzleORM"]
  API --> LLM["llmProvider (Ollama / OpenAI-compatible)"]
  API --> TTS["Edge TTS 语音桥接 (:9891)"]
```

开发遵循文档驱动流程（需求 → 架构决策 → 实施计划 → 接口约定 → 代码 → 验证记录），详见 [架构说明](docs/ARCHITECTURE.md)。

## 界面预览

> 以下为早期版本（v0.2）功能演示截图，展示角色管理、持久化对话与跨会话长期记忆流程；v0.3+ 已升级为新版界面与三位原创陪伴角色（苏晚、许知遥、夏栀）。旧版第三方角色及形象权利归各自权利人。

![角色列表与模型状态](docs/screenshots/character-dashboard.png)

| 持久化对话 | 跨会话长期记忆 |
| :---: | :---: |
| ![持久化对话](docs/screenshots/persistent-conversation.png) | ![跨会话长期记忆](docs/screenshots/long-term-memory.png) |

## 项目结构

```text
apps/
  web/           Next.js 网页客户端，仅 UI 与同源 API 转发
  desktop/       Electron 桌面客户端，管理 Web 与 API 两个进程
services/
  api/           独立 Node.js HTTP API、业务服务与 SQLite 仓储
packages/
  contracts/     共享类型、输入校验和角色语音配置
docs/
  requirements/  需求与验收标准
  architecture/  架构决策
  plans/         实施计划
  api/           接口约定
  validation/    实际验证记录
scripts/         开发、构建、初始化、基准测试和验证工具
```

## Windows 安装包与账号

下载 [最新 Windows 安装包](https://github.com/qq2649007253-hash/CharacterOS/releases/latest)，安装后首次启动会显示管理员初始化页面。安装包不包含作者的账号、聊天记录或数据库。

本地体验时可自行创建以下示例账号：

- 管理员用户名：`admin`
- 管理员密码：`admin123456`

这组公开示例不会自动创建，只有在初始化页面填写并提交后才可登录。已有账号升级后保留原密码；共享或联网部署时请自行设置其他密码。普通用户通过注册创建账号，首次进入会获得三位默认角色。

桌面包内置 Node、Web 和 API；对话需准备 Ollama 或 OpenAI-compatible 推理服务，自然语音需按下方说明配置语音服务。

## 快速启动

需要 Node.js 24（或 >=20）、pnpm 11.19。

### 方式一：本地 Ollama（默认）

```bash
# 默认推荐模型（约 18GB；8GB 显存/快速体验可先改用 qwen3:4b 或 qwen3:8b）
ollama pull qwen3.8:27b
pnpm install
pnpm dev
```

默认网页 `http://127.0.0.1:3100`，API `http://127.0.0.1:4318`，Ollama `http://127.0.0.1:11434`。

### 方式二：OpenAI-compatible 后端（vLLM / SGLang / MNN-Chat / 云端 Qwen API）

无需修改前端或业务代码，只需通过服务端环境变量切换：

```powershell
$env:LLM_PROVIDER="openai"
$env:LLM_BASE_URL="http://127.0.0.1:8000/v1"   # 兼容仅填主机端口，自动补全 /v1
$env:LLM_MODEL="Qwen/Qwen3-8B"                  # 可选：覆盖角色默认模型名
$env:LLM_API_KEY=""                             # 本地推理可留空，云端填 API Key
# 可选：单独指定 Embedding 服务地址/模型
# $env:LLM_EMBED_BASE_URL="http://127.0.0.1:8001/v1"
# $env:LLM_EMBED_MODEL="bge-m3"
pnpm dev
```

当 `LLM_PROVIDER=openai` 时，聊天接口会自动使用 SSE 流式解析器（`data: [DONE]` 终结校验），`complete()` 会请求 JSON 对象并在部分轻量端侧服务返回 HTTP 400 不支持 `response_format` 时自动回退重试。

### 前后端独立构建与启动

```bash
pnpm build:api
pnpm start:api
# 另一终端
pnpm build:web
pnpm start
```

常用环境变量：`CHARACTEROS_API_URL`（前端转发地址）、`API_PORT`（API 端口）、`CHARACTEROS_DATA_DIR`（数据库目录，默认 `data/characteros.db`）、`OLLAMA_BASE_URL`（Ollama 地址）、`LLM_PROVIDER` / `LLM_BASE_URL` / `LLM_MODEL` / `LLM_API_KEY`（模型提供方配置）。

## 原创角色

- 苏晚：街角书店主理人，温柔倾听与夜间陪伴。
- 许知遥：独立设计师，清醒、务实的生活同行者。
- 夏栀：自由插画师，轻松分享日常的小发现。

角色拥有不同背景、语言习惯、开场白和声线。默认插画随仓库提供，初始化不会覆盖用户已编辑的同名角色。旧版角色仅收起展示，原 ID、聊天与记忆保留，可在首页开启“显示原有角色与历史对话”。旧版第三方角色及形象的权利仍归各自权利人。

角色图为 AI 生成原创场景立绘，存放在 `apps/web/public/companions`。生成素材不代表真实人物。

## 语音

日常朗读使用 [edge-tts](https://github.com/rany2/edge-tts) 接入微软 Edge 在线语音，无需 API 密钥。需要网络，待朗读的文字会发送给微软，不发送整段会话历史、记忆或角色图片。社区接口没有付费服务的可用性保证。

```powershell
pnpm tts:setup
pnpm tts
```

苏晚使用晓晓，许知遥使用晓伊，夏栀使用晓臻（台湾国语），并保留角色节奏设置。点击“听这段回复”播放，可停止或取消。在线失败显示错误，不自动切回本地语音。旧 Kokoro 实验脚本仍可通过 `pnpm tts:local` 单独运行，但不再是应用默认语音后端。

语音桥接接口集中在 `services/api/src/routes/tts/route.ts` 与 `scripts/edge-tts-server.py`，后续可按同一 HTTP 协议替换为自建 `GPT-SoVITS` 等本地语音服务。

## 桌面端打包

```bash
pnpm desktop:dev
pnpm desktop:pack
pnpm desktop:build
```

打包输出位于 `dist-desktop`。桌面包内置 Node.js，分别启动独立 API 和 Web 服务，使用动态本地端口。用户数据库位于 Electron `userData/data`；模型文件和个人聊天不会打包进应用。

## 验证与基准

```bash
pnpm check:boundaries
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:api
node scripts/benchmark-performance.mjs
```

CI 执行同一套静态检查、测试与构建流程。HTTP 冒烟测试使用临时数据库，不操作个人聊天。

[接口文档](docs/api/http.md) · [0.2 验证记录](docs/validation/0.2.md) · [0.4.1 验证与基准记录](docs/validation/0.4.1.md)

## 登录与账号权限

普通用户管理自己的角色、会话、知识与记忆。管理员另有账号创建、停用、角色调整、全局调试和评测权限。管理员的个人角色列表同样按账号隔离；全局调试记录可能含其他用户的运行信息，仅管理员可见。

首次初始化没有默认密码，用户名为 3–32 位字母、数字或下划线，密码至少 10 位。退出、停用或角色调整会撤销服务端会话。账号管理最多显示 500 个账号，适用于当前本机使用规模。当前未提供密码找回、邮件验证或多设备账号同步。

API 只监听本机。Cookie 使用 `HttpOnly`、`SameSite=Strict`，生命周期 7 天；密码使用随机盐与 `scrypt`。若以后部署 HTTPS，需启用 `CHARACTEROS_SECURE_COOKIE=1`，并另外评估公网部署安全配置。登录、注册及初始化共用本进程 15 分钟 40 次限额，最多两个并行密码运算；重启会清除限流计数。

未登录的 seed 脚本不再写入数据。所有业务 API 需要会话 Cookie；迁移前请备份 `data/characteros.db`。

## 分享角色

角色卡中的分享入口可生成、撤销分享链接或导出角色 JSON。接收者从首页的“添加朋友分享的角色”入口预览并导入。仅分享角色配置，不包含聊天、记忆与知识库。链接限同一服务使用，跨电脑请发送角色文件。已导出文件及对方已有副本无法撤回。

## Qwen3.8 本地对话

默认模型为 `qwen3.8:27b`，请先升级 Ollama，再执行 `ollama pull qwen3.8:27b`。模型下载约 18GB；8GB 显存设备会使用部分系统内存，回复速度受硬件影响。Qwen3.8 请求关闭思考，使用 4096 token 上下文和最多 512 token 输出以控制本地开销；其他模型不受此配置影响。已有角色可在编辑页面更换模型，聊天和记忆不会被删除。
