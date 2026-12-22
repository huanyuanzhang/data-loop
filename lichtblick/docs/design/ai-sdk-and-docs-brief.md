# AI SDK、Skill 与机器可读文档集成方案 Brief

> 状态：方向已定，待 POC 与接口评审
> 日期：2026-09-11
> 关联方案：[用户帮助中心 Brief](./user-help-docs-site-brief.md)
> 现有基础：[AI Control](../features/ai-control/README.md)

---

## 1. 背景与目标

Lichtblick 已经具备面向 AI 的初步控制能力：

- `packages/lichtblick-ai/` 提供 CLI、Skill、workflow 和 JSON 输出
- Electron 主进程在 `127.0.0.1:52631` 提供本地 HTTP 控制入口
- Renderer 中的 `AIControlBridge.tsx` 可读取 topic/schema/source 状态，并操作 playback、layout、panel 和 workspace
- `capabilities` 端点可描述当前 build 已实现的部分能力

与此同时，项目正在建设新的用户帮助中心。此时应把用户文档、开发文档、SDK、AI 工具和 Skill 作为同一套产品能力设计，避免形成以下割裂：

- 用户知道按钮在哪里，AI 不知道如何调用
- AI 能发命令，但不知道能力适用条件和“为什么看不到”
- CLI、HTTP、MCP、Skill 分别维护参数说明并逐渐漂移
- 应用升级后 Skill 仍假定旧接口存在
- AI 直接读取高频原始消息，造成内存、延迟和上下文浪费

本方案目标是建立一层稳定、可协商、可审计、可文档化的 AI 能力面，让 Lichtblick 同时成为：

1. 人可使用的机器人可视化与诊断工具
2. 程序可调用的 Headless SDK
3. AI 可发现和执行的工具集合
4. AI 可检索和解释的领域知识库

## 2. 核心判断

### 2.1 应当抽取 SDK，但不能原样导出 MessagePipeline

当前 `MessagePipelineContext` 同时包含：

- Player 状态和 topic/schema
- subscriber/publisher 管理
- parameter/service/publish 操作
- playback 控制
- batch iterator
- frame pause 等 Renderer 生命周期能力

它是应用内部组合接口，不是稳定的公共 SDK。直接对外发布会把 React 生命周期、播放器实现和内部状态结构变成兼容性负担。

正确方向是在 MessagePipeline、Player、LayoutManager、PanelCatalog 之上定义一层无 UI 的稳定 facade，只暴露经过约束、可序列化、可版本化的能力。

### 2.2 文档进入 SDK 应采用“索引与快照”，不能复制内容源

完整用户文档继续唯一维护在 `docs/user-guide/`。SDK/Skill 分发时携带：

- 与当前应用版本匹配的 capability manifest
- 生成的紧凑 API reference
- Skill 与 workflow
- 文档版本、在线地址和离线索引

不把完整用户文档复制成另一套手工维护文件。需要离线全文文档时，应直接打包 Rspress 的构建产物或 Markdown 派生产物。

### 2.3 CLI、MCP 和 Electron Skill 必须共享同一个能力契约

不建立三套独立业务实现。它们只是同一组能力的不同传输或呈现方式：

- TypeScript SDK：进程内调用
- Electron Adapter：连接运行中的桌面应用
- CLI：适合 shell、自动化脚本和通用 AI agent
- MCP：适合支持结构化 tool calling 的客户端
- Skill：告诉 AI 如何选择工具、组合 workflow、解释结果和处理风险

## 3. 目标架构

```text
用户文档 / Feature 文档 / Capability Registry
                    │
                    ├── Rspress HTML + Markdown + llms.txt
                    ├── SDK API reference
                    ├── capabilities.json
                    └── Skill references / workflows

Player / MessagePipeline / Layout / Panel / Diagnostics
                    │
                    ▼
          @lichtblick/headless-sdk
        稳定 facade、类型、限制、错误模型
                    │
          ┌─────────┼─────────┐
          ▼         ▼         ▼
    In-process   Electron    Future Web
     Adapter      Adapter      Adapter
                    │
                    ▼
        Local transport: HTTP / MCP
                    │
              ┌─────┴─────┐
              ▼           ▼
       lichtblick-ai CLI  AI Skill/Agent
```

## 4. 包与职责边界

### 4.1 `@lichtblick/ai-contracts`

只包含稳定、可生成、可跨进程共享的契约：

- capability ID 和版本
- TypeScript request/response 类型
- JSON Schema
- 风险等级与是否需要确认
- 标准错误码
- 资源限制字段
- 对应用户文档、SDK 文档和 workflow ID

该包不得依赖 React、Electron、播放器实现或 Node 专用 API。

示例：

```ts
type CapabilityDescriptor = {
  id: string;
  version: number;
  mode: "read" | "write" | "destructive";
  inputSchema: JsonSchema;
  outputSchema: JsonSchema;
  documentation: string;
};
```

### 4.2 `@lichtblick/headless-sdk`

定义与运行环境无关的高层接口：

```ts
interface LichtblickClient {
  capabilities(): Promise<CapabilitySet>;
  dataSources: DataSourceApi;
  topics: TopicApi;
  playback: PlaybackApi;
  layouts: LayoutApi;
  panels: PanelApi;
  diagnostics: DiagnosticsApi;
}
```

第一阶段建议只纳入稳定、低风险能力：

```ts
interface TopicApi {
  list(): Promise<readonly TopicSummary[]>;
  schema(topic: string): Promise<MessageSchema>;
  sample(topic: string, options?: SampleOptions): Promise<MessageSamplePage>;
  query(topic: string, options: BoundedRangeQuery): AsyncIterable<MessageBatch>;
}

interface PlaybackApi {
  status(): Promise<PlaybackStatus>;
  play(): Promise<PlaybackStatus>;
  pause(): Promise<PlaybackStatus>;
  seek(time: Time): Promise<PlaybackStatus>;
}
```

后续再迁移 layout、panel 设置和 publish/service 等写能力。

### 4.3 Runtime Adapters

Adapter 负责把稳定 SDK 映射到现有实现：

| Adapter | 职责 | 禁止事项 |
|---|---|---|
| MessagePipeline Adapter | topic/schema、受限 sample、时间范围查询、播放状态 | 对外暴露 store、subscriber ID、frame pause |
| Layout Adapter | 布局读取、创建、切换和保存 | 暴露 provider 私有 action 或未版本化 layout 内部字段 |
| Panel Adapter | panel catalog、实例配置、settings-tree 操作 | 让调用方直接操作 React component 实例 |
| Diagnostics Adapter | topic freshness、频率、告警、可见性原因 | 无限制扫描全部消息或返回不可序列化对象 |
| Electron Adapter | 进程桥接、窗口选择、本地文件打开 | 把任意 JavaScript 字符串作为公共调用协议 |

### 4.4 `@lichtblick/lichtblick-ai`

继续承担分发和人机入口：

- CLI 参数解析
- 本地客户端
- workflow runner
- `SKILL.md`
- `agents/openai.yaml`
- workflow 模板
- 生成的 capability/API reference

CLI 不再手工维护一份独立 endpoint 定义，而是消费 `ai-contracts`。

## 5. 能力模型

### 5.1 稳定 ID

采用领域化 ID，不以当前 HTTP path 作为永久身份：

```text
app.status
data-source.list
data-source.status
data-source.connect
topic.list
topic.schema
topic.sample
topic.query-range
playback.status
playback.seek
layout.create
panel.settings.set
diagnostics.visibility.explain
```

HTTP path、CLI 命令和 MCP tool name 都映射到 capability ID。

### 5.2 版本协商

每次连接先读取能力清单：

```json
{
  "contractVersion": 1,
  "appVersion": "1.24.39",
  "capabilities": {
    "topic.schema": 1,
    "topic.sample": 1,
    "panel.settings.set": 2
  },
  "limits": {
    "maxResponseBytes": 4194304,
    "maxSamples": 100,
    "maxRangeSeconds": 60
  }
}
```

Skill 和客户端必须基于实际返回值决策，不能假定所有安装版本都支持最新命令。

### 5.3 错误模型

统一返回机器可处理的错误：

```json
{
  "ok": false,
  "error": {
    "code": "TOPIC_NOT_FOUND",
    "message": "Topic /camera/front is not available",
    "retryable": false,
    "details": {
      "availableCandidates": ["/camera/front/image"]
    },
    "documentation": "/help/troubleshooting/topic-not-visible"
  }
}
```

不得只依赖自由文本错误，也不应把全部业务错误统一转成 HTTP 500。

## 6. 面向 AI 的消息读取边界

AI 不应默认订阅并读取完整高频消息流。Topic API 必须提供受限读取模式：

| 模式 | 用途 | 默认限制 |
|---|---|---|
| `schema` | 先理解字段结构 | 不返回消息内容 |
| `sample` | 查看少量代表数据 | 限条数、字节数、字段深度 |
| `latest` | 获取最新状态 | 每 topic 一条 |
| `aggregate` | 频率、范围、缺失率、数值统计 | 优先返回摘要 |
| `query-range` | 精确排障 | 必须限定 topic、起止时间和最大结果量 |
| `stream` | 实时代理场景 | 显式订阅、背压、超时和取消机制 |

二进制大字段、图像、点云和视频默认只返回元数据及可选缩略/摘要，不直接写入 AI 上下文。

## 7. 文档与代码同步契约

### 7.1 内容单源

| 信息 | 唯一维护位置 | 派生产物 |
|---|---|---|
| 用户操作与排障 | `docs/user-guide/` | HTML、Markdown、LLM 索引 |
| 产品与架构决策 | `docs/features/*` | 开发者链接和维护上下文 |
| API schema | `@lichtblick/ai-contracts` | SDK 类型、OpenAPI/MCP/CLI reference |
| AI 使用策略 | `packages/lichtblick-ai/assets/SKILL.md` | 安装包 Skill |
| 标准自动化流程 | `packages/lichtblick-ai/assets/workflows/` | Skill 示例、文档引用 |

### 7.2 自动生成和校验

构建流程应完成：

1. 从 capability registry 生成 `capabilities.json`
2. 从 TypeScript/JSON Schema 生成 SDK/API reference
3. 校验用户文档 frontmatter 引用的 capability、workflow 和 SDK symbol
4. 校验所有公开 capability 都存在文档链接
5. 校验所有 write/destructive 能力都标注风险等级和确认策略
6. 生成 Skill references，避免手工复制长命令表
7. 输出覆盖矩阵，展示 UI surface、feature、文档和 AI 能力的关系

### 7.3 改动文档分类

- 用户可见行为变化：更新用户文档和 release notes
- SDK breaking change：更新 SDK changelog、migration guide 和 capability version
- 新增 AI 能力：更新 contract、Skill reference 和对应用户文档
- 内部重构但契约未变：只更新 `docs/features/*/impl.md`

SDK 不携带完整 Git 改动历史，只携带与当前版本相关的 changelog 摘要和迁移信息。

## 8. Skill 与 MCP 设计

### 8.1 一份核心 Skill，多种 Adapter

只维护一份 Lichtblick 核心 Skill。Skill 在执行前：

1. 检查可用传输：MCP、CLI 或 Electron 本地服务
2. 调用 `capabilities`
3. 根据任务选择只读或写能力
4. 优先读取 schema/状态，再执行变更
5. 执行后回读状态验证结果
6. 遇到能力缺失时降级或解释，不猜测不存在的接口

所谓 Electron Skill 应表现为核心 Skill 的 Electron Adapter 说明，而不是复制一整份独立命令文档。

### 8.2 MCP

MCP 层应直接从 capability registry 注册工具，并映射同一套 handler。首批工具建议：

```text
lichtblick_get_capabilities
lichtblick_get_status
lichtblick_list_topics
lichtblick_get_topic_schema
lichtblick_sample_topic
lichtblick_get_playback_status
lichtblick_seek_playback
lichtblick_explain_visibility
```

MCP 不是新的业务层；它只是 SDK 的协议适配器。

## 9. 安全与审计

现有本地 HTTP 服务绑定 `127.0.0.1`，但长期方案仍需补充：

- 启动时生成随机会话 token
- 校验 `Origin`，或默认拒绝浏览器跨域调用
- 限制请求体和响应体大小
- 请求超时与并发限制
- write/destructive 能力分级
- 文件路径规范化和允许范围
- publish、service call、参数修改默认需要明确授权
- 记录 capability ID、调用时间、目标、结果和调用来源
- 禁止把任意 JavaScript 字符串作为外部协议的一部分

只读状态查询可以默认开放；改变播放、布局、panel 的操作应可审计；对机器人产生外部影响的 publish/service 能力必须采用更严格的显式授权。

## 10. 渐进实施计划

### 阶段 0 — POC 与边界验证

- 从当前实现选取 `capabilities`、`topics`、`topic schema`、`playback status` 四个只读端点
- 定义 capability registry 与统一错误模型
- 验证 Renderer Adapter 能否在不复制 store 状态的情况下实现这些接口
- 验证 capability → CLI reference → Skill reference → 用户文档反链生成链路

### 阶段 1 — Contract 和只读 SDK

- 新建 `ai-contracts` 与 `headless-sdk`
- 实现 app/source/topic/schema/playback status
- 增加受限 `topic.sample` 与 diagnostics 摘要
- CLI 改为消费统一 contract

### 阶段 2 — Electron Adapter 与传输治理

- 让现有 AI Control HTTP server 调用 SDK Adapter
- 逐步减少 `executeJavaScript` 字符串桥接
- 加入 token、限流、超时、错误码和审计
- 保持现有 CLI 命令兼容

### 阶段 3 — MCP 与统一 Skill

- 从 registry 生成或注册 MCP tools
- Skill 执行前进行 capability negotiation
- 合并重复命令说明，保留 CLI fallback
- 为标准排障场景提供高质量 workflow

### 阶段 4 — 写能力迁移

- Layout API
- Panel catalog/config/settings API
- Workspace API
- 按风险等级评审 publish、parameter 和 service call

### 阶段 5 — 文档闭环

- 用户帮助中心加入“AI 可以如何操作本功能”段落
- SDK/API 文档、Skill reference 和能力覆盖矩阵自动生成
- CI 校验文档、contract、workflow 和实现不存在悬空引用

## 11. 验收标准

### 架构

- 公共 SDK 不依赖 React、Electron、DOM 或具体 store
- CLI、HTTP、MCP 使用同一个 capability registry 和 handler 语义
- `AIControlBridge.tsx` 不再是新增 AI 能力的唯一入口

### 兼容性

- 老版本 CLI 命令在迁移期间保持可用
- 客户端能根据 capability version 做降级
- SDK breaking change 有 migration guide

### 性能

- topic 读取有条数、字节、时间范围和并发限制
- 图像、视频、点云等大数据默认不进入 AI 文本上下文
- 所有长操作可超时、取消或返回进度

### 安全

- 本地传输要求会话凭证并限制来源
- 写操作有明确风险等级和审计记录
- 外部协议无法执行任意 Renderer JavaScript

### 文档

- 每个公开 capability 都有用户说明或 API reference
- 用户文档可反查 feature、源码、SDK symbol 和 AI workflow
- SDK、Skill 和在线文档能声明其对应的应用版本
- 机器可读索引可在无 UI 情况下被 CLI/MCP 查询

## 12. 本期范围与非目标

本期应完成设计、POC、contract 和少量只读能力，不应一次性重写整个 MessagePipeline。

暂不承诺：

- 在 Node 中完全复刻所有 Player 和 Renderer 行为
- 让 AI 无限制读取全部原始消息流
- 自动把每个内部函数变成 MCP tool
- 同时支持所有第三方 Agent 协议
- 把完整用户文档复制进每个 SDK 安装包
- 未经确认调用可能影响真实机器人的 publish/service 接口

## 13. 待 POC 回答的问题

1. Headless SDK 首期运行在 Renderer 内还是可下沉到独立 worker/Node 进程？
2. 哪些 topic 查询可以直接复用 `getBatchIterator()`，哪些必须经过播放器能力判断？
3. `topic.sample` 如何统一处理 protobuf、ROS、JSON 和二进制大字段？
4. Layout 和 Panel 的哪些结构可以成为稳定公共类型，哪些只能保留为 opaque config？
5. MCP 采用内嵌 stdio server、Electron 本地 HTTP 包装，还是两者并存？
6. 在线文档不可达时，安装包应携带完整离线站点还是紧凑 AI reference？
7. capability registry 由代码生成文档，还是由 schema 文件生成 TypeScript handler 类型？

推荐先用阶段 0 的四个只读端点做 POC，再决定 SDK 的最终进程边界和传输实现。
