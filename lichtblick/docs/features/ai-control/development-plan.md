# Lichtblick 完整 AI 能力开发计划

> 状态：进行中。本文是后续开发的唯一任务路线图；已有实现请以 [README.md](./README.md)、[impl.md](./impl.md)、[能力迁移矩阵](./impl-capability-migration.md) 和运行中客户端的 `capabilities` 为准。
> 更新日期：2026-09-23。目标分支：以当前 `temp_dev` 的 AI Control 实现为基线；后续开发者开始前须重新核对 HEAD、工作区和安装产物。
> 关联设计：[design.md](./design.md) · [AI SDK 与文档 brief](../../design/ai-sdk-and-docs-brief.md) · [用户说明](../../user-guide/business/extensions/ai-control.md)。

## 1. 产品目标与完成定义

用户安装并启动 Lichtblick 桌面客户端后，外部 AI Agent 应能通过 `lichtblick-ai` CLI 或本机 stdio MCP 接入**当前运行的实例**，理解当前机器人数据，给出带证据的排障结论，并在受控确认后调整调试工作区。CLI 与 MCP 是受支持的产品入口。应用内 `AiControl` 面板已从新建面板列表隐藏；其实现暂时保留以加载已有布局，不再作为后续能力依赖。

完整能力分为六个层次，按风险递增：

1. **发现**：协商版本/能力/限制，识别当前实例、数据源、topic、schema、面板、布局和播放状态。
2. **取证**：对录制与实时数据作有界采样、范围查询、聚合、字段提取和跨 topic 时间对齐，输出可复核的证据引用。
3. **诊断**：解释缺消息、掉帧、延迟、乱序、字段或可见性问题；区分已验证结论与推测。
4. **编排**：生成、校验、预览、确认并应用播放/布局/面板/订阅操作；执行后回读状态。
5. **集成**：通过 CLI、MCP、Skill、工作流及稳定 SDK 使用同一份能力契约；安装后能被外部客户端发现和调用。
6. **受控扩展**：截图/导出、连接数据源、多实例、长期任务、机器人 publish/service/参数写入等按独立风险门槛增量开放。

完成不等于源码存在。一个能力只有在**契约、handler、承诺公开的 CLI/MCP 映射、受支持来源实测、安装包验证、文档**六项均有证据时，才可标记为“已交付”。暂不向 MCP 公开的写能力须明确登记原因。Registry 的 `implemented` 仅说明当前构建声明并提供 handler，不代表跨来源、跨平台或安装包验收已完成。

首个贯穿验收场景：安装正式客户端，打开 MCAP，让外部 Agent 回答“刹车异常发生在什么时候，规划指令与车辆反馈是否一致？”Agent 读取真实 topic/schema，限定时间窗口取证，给出来源、topic、字段、时间、样本量和截断信息；随后生成 Plot/3D 布局计划，展示 diff，经确认后应用，并回读面板、订阅、可见状态。整个流程不打开 AI 面板。CLI 与 MCP 各走一遍，结果语义一致。

## 2. 当前基线：可复用但不能当作最终验收

| 位置                                                                              | 当前事实                                                   | 后续核查重点                                                                                                              |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `packages/lichtblick-ai-contracts/`                                               | 有 capability registry、schema、错误码、资源限制及生成参考 | `implemented`、实际 handler、CLI/MCP、用户文档是否一致；输出 schema 是否验证                                              |
| `packages/lichtblick-ai/`                                                         | 有 CLI、workflow、stdio MCP、Skill 资源                    | 真实 MCP 客户端兼容、写工具边界、安装后可执行与 Node 依赖                                                                 |
| `packages/lichtblick-headless-sdk/`                                               | 有接口骨架                                                 | 是否真正有可用 facade、adapter 与独立调用示例；不可把类型骨架当 SDK 交付                                                  |
| `packages/suite-desktop/src/main/aiControl.ts`                                    | 本机 HTTP、会话 token、限额、审计、结构化 Renderer IPC 桥  | 已完成 `instanceId`、稳定窗口选择、请求超时和会话清理；窗口关闭/真实多实例仍需安装验收                                    |
| `packages/suite-desktop/src/renderer/aiControlCapabilities.ts`                    | 有状态、topic、诊断和布局等 handler                        | 录制/实时来源差异、证据准确性、订阅清理、读写边界                                                                         |
| `packages/suite-base/src/panels/AiControl/`                                       | 遗留模型驱动面板仍可按已有布局加载，添加面板列表中隐藏     | CLI/MCP 验收不依赖面板；后续如彻底删除，需单独处理旧布局兼容                                                              |
| `electronBuilderConfig.js`、Linux `postinst`、macOS `pkg-scripts`、Windows `nsis` | 打包资源、`.deb`、`.pkg` 和 NSIS CLI 入口已配置            | Linux `.deb`、macOS `.pkg` 与 Windows NSIS 提供安装后 CLI；Windows 仍需主机实测，macOS DMG/ZIP 使用应用资源入口或手动链接 |

当前 MCP 仅公开 `status: implemented` 且 `mode: read` 的能力；`layout.apply-plan` 虽在契约中标为 implemented，MCP 不会公开。MCP 已迁移到官方 TypeScript SDK v2，stdio 服务以 `legacy: "reject"` 锁定 MCP `2026-07-28`，按 `server/discover`、`tools/list`、`tools/call` 验收；旧客户端兼容性单独记录，不把协议版本直接回显当作协商。

旧 CLI 路由和新 capability 是并行层。`data-source.connect`、`playback.seek`、`layout.create`、`panel.settings.set` 等在 registry 中仍为 planned；有旧 CLI 命令不等于统一契约或 MCP 已实现。以 [迁移矩阵](./impl-capability-migration.md)为逐项迁移起点，每轮工作完成后同步更新。

## 3. 不变量和设计边界

- **能力单源**：capability ID、版本、输入/输出 schema、错误码、风险、限制、文档链接由 `ai-contracts` 管理；CLI、MCP、Skill、SDK 不各写一份业务规则。所有入口进入同一调度器和 handler。
- **外部入口为产品入口**：独立 Agent 不需要访问 React 组件、DOM 或应用内面板配置。隐藏的遗留面板不参与 CLI/MCP 能力设计。
- **运行中实例为事实源**：查询、布局和播放动作以客户端当前状态为准；响应包含实例/来源/布局修订信息，切换后旧证据与计划要失效。
- **有界读取**：限制条数、字节、字段深度、时间范围、并发、超时和订阅时长；图片/视频/点云默认只返回元数据与截断原因。所有限制由服务端执行，且与 manifest 一致。
- **可审查写入**：读取不需用户逐项确认；改变工作区的操作按风险分级。高风险动作需要真实可执行的确认策略，不能只靠 MCP annotation；应用后必须回读。影响机器人的操作另设权限边界。
- **稳定协议**：外部接口不传任意 JavaScript，不暴露 Renderer store、subscriber ID 或未版本化内部对象。传输失败和业务失败分别编码。
- **来源诚实**：实时来源不能做录制范围查询时返回 `UNSUPPORTED_BY_SOURCE`；不把“无法验证”说成“没有异常”。
- **兼容迁移**：旧 CLI 命令在有等价新能力和回归证据之前保留；不能让 fallback 掩盖统一契约中的业务失败。

## 4. 目标架构与包职责

```text
外部 Agent ── CLI / Skill ──┐
          └─ MCP stdio ────┤
遗留应用面板（隐藏）─────────┤
                           ▼
                 capability 协商与调度
                           │
             schema / 权限 / 限额 / 审计
                           │
           稳定 facade + Runtime adapters
                 │                 │
        Player / MessagePipeline   Layout / Panel / Workspace
                           │
               当前 Lichtblick 实例
```

| 层              | 责任                                                          | 典型位置                                                      |
| --------------- | ------------------------------------------------------------- | ------------------------------------------------------------- |
| Contract        | 稳定 ID、版本、JSON Schema、错误模型、风险、限制              | `packages/lichtblick-ai-contracts/`                           |
| Facade          | 与 UI 无关的业务接口和结果类型；可用 adapter 实例化           | `packages/lichtblick-headless-sdk/`                           |
| Runtime adapter | 读取 Player/MessagePipeline，执行 Layout/Panel/Workspace 操作 | `packages/suite-desktop/src/renderer/` 与现有 suite-base 服务 |
| 本地传输        | 会话、窗口定位、请求转发、取消和审计；只监听本机              | `packages/suite-desktop/src/main/aiControl.ts`                |
| 外部入口        | CLI、MCP、workflow、Skill、安装资源                           | `packages/lichtblick-ai/`                                     |
| 遗留应用内入口  | 从添加面板列表隐藏；仅保留旧布局加载兼容                      | `packages/suite-base/src/panels/AiControl/`                   |

Headless SDK 的目标是稳定 facade，不要求在 Node 中重做全部 Player。首个 adapter 可仍运行在 Renderer；公开类型和能力语义不得依赖 Electron/React。是否下沉到独立进程由阶段 A 的 POC 决定。

## 5. 能力目录与交付顺序

下表是**目标能力**，不是当前 manifest。每包先查 registry 与迁移矩阵，再定新 ID、版本或复用旧 ID。标记为“后期评审”的项目未经设计与 POC 不得直接声明 implemented。

| 领域             | 目标能力与行为                                                                                                      | 首要阶段      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- | ------------- |
| 发现/实例        | `capabilities`、`app.status`；实例 ID、版本、活跃窗口、来源和限制；需要时显式选实例                                 | A、B          |
| 数据源           | `data-source.list/status/schema/connect/disconnect`；打开本地文件/URL，连接状态与错误回读                           | C、F          |
| Topic/schema     | `topic.list/schema/describe`；按名称/schema/字段搜索及分页；标注来源和语义依据                                      | C             |
| 消息读取         | `topic.sample/latest/query-range/stream`；录制迭代与实时短时订阅分开实现，统一限额、取消和截断                      | C、D          |
| 统计/诊断        | `topic.aggregate`、`diagnostics.visibility.explain`；频率、延迟、乱序、缺失、告警、TF/显示原因；跨 topic 对齐与比较 | D             |
| 播放             | `playback.status/play/pause/seek/speed`；时间基准、seek 后状态和到达目标时间的确认                                  | E             |
| 布局/面板        | `layout.list/get/plan/validate/diff/apply-plan`、panel catalog/describe/settings；计划过期、配置校验、应用后回读    | E             |
| 工作区/导出      | 证据定位、可见状态、截图或诊断导出；敏感内容和大文件边界                                                            | E、F          |
| Agent 编排       | CLI workflow、MCP tools、Skill、步骤引用、可取消任务、能力降级                                                      | B、F          |
| 机器人外部副作用 | publish、service、参数写入、远程命令；独立授权与审计模型                                                            | H（后期评审） |

“自动订阅”应通过面板配置/明确的短时读取订阅实现；不得新增永不退订的全局订阅。跨 topic 分析需要声明时间基准、允许误差、缺失/乱序规则和来源切换处理，不能按当前 frame 中消息顺序直接推断因果。

## 6. 分阶段任务包

每包以独立提交/PR、独立交接记录交付。主依赖为 `A → B → C → D`；D 后可先实施 F 的只读 MCP/Skill/SDK 与 G 的只读安装验收，形成 M1。E 的受控写入可与只读集成分 worktree 并行，随后完成 F 的写工具及 G 的写入安装验收，形成 M2。不得让两个任务同时改 registry、`AIControlBridge.tsx` 或同一份 feature 文档。

### A. 契约基线与技术 POC

**前置**：无。**目的**：在修改业务行为前确认已有实现与真实外部可用性。

**当前进度（2026-09-18）**：已完成最小 SDK facade POC、handler 差集检查和 MCP v2 基础 POC。`headless-sdk/src/client.ts` 提供 transport-neutral facade，Renderer adapter 通过该 facade 暴露 `app/topics/playback/dataSources` 只读接口；`ai-contracts/scripts/check-runtime-handlers.ts` 已确认 16 个 `implemented` capability 与 handler 一一匹配；官方 `serveStdio` 已能以 `legacy: "reject"` 启动，`server/discover`、`tools/list` 和无桌面实例时的结构化 `BRIDGE_NOT_READY` 调用链已通过 smoke。B 阶段的结构化 IPC、`instanceId` 和稳定窗口选择已落地；E 阶段的外部布局计划已加入服务端 `planId + confirmationToken`；G 阶段增加了安装资源静态审计。真实 MCP host、干净 `.deb` 虚拟机和真实 MCAP 安装验收仍待完成。

可复现校验命令：

```bash
yarn workspace @lichtblick/ai-contracts check:handlers
yarn workspace @lichtblick/lichtblick-ai build
printf '%s\\n' '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}' | node packages/lichtblick-ai/dist/mcp.js
```

1. 用当前源码、生成 manifest、安装包三列审计每个能力：descriptor/handler、CLI/MCP 映射、文档、来源支持、实测证据。逐项更新迁移矩阵，找出假 `implemented`、悬空文档和 CLI fallback 掩盖的失败。
2. 验证 `headless-sdk` 的接口骨架与真实 handler 如何组合；做最小 facade POC（例如 `app.status`、`topic.schema`），确定 runtime adapter 的进程边界。不得直接导出 MessagePipeline/store。
3. 核对现有本地服务安全、窗口选择、token、端口占用、卸载与退出清理；列明安装平台与 Node 运行时依赖。
4. 对 MCP 官方 TypeScript SDK v2 做单独 POC：Node/TS/esbuild/Electron 打包兼容、`2026-07-28` 协议协商、旧客户端互通、取消/错误语义。若现有打包链不兼容，保留同一 server facade 并记录兼容边界，不能回退为无版本协商的自维护协议。
5. 定义 `instanceId`、`sourceRevision`、`layoutRevision`、`EvidenceRef`、`AIResponse`、`OperationReceipt` 的字段和失效规则，优先复用现有契约；对外部写操作列风险矩阵。

**验收**：提交可复现 POC 命令和结果、能力覆盖矩阵、协议/打包决策。`implemented` 与 handler 差集为零；计划与当前用户文档明确区分“源码存在”和“已安装验证”。SDK facade、实例选择、安装运行时和 MCP 目标版本的决策以本文为准。

### B. 统一调度、本地传输与外部入口可靠性

**实现进度（2026-09-18）**：主进程与 renderer 已通过 preload 白名单 IPC 传输结构化请求；AI 会话文件包含 `instanceId`，CLI 自动发送实例头；目标窗口不再取焦点窗口，服务关闭清理当前 token 的会话文件。请求/响应 envelope、限额、超时、写请求去重和错误语义沿用 A 阶段契约。离线、错误 token、超限、窗口重启和真实多窗口切换仍需安装桌面端后验收。

**前置**：A。**位置**：`ai-contracts`、`headless-sdk`、`main/aiControl.ts`、preload/renderer adapter、`lichtblick-ai/client.ts`。

1. 把新增能力统一进 dispatcher：输入和输出校验、统一 `ok/data/error`、capability 版本协商、限额、取消、审计。当前 draft-07 子集校验器若无法覆盖公开 schema（如 `$ref`），先通过 POC 选用完整校验器或收窄 schema；不得静默跳过关键约束。
2. 已把 `executeJavaScript` 字符串桥替换为白名单式结构化 IPC，并校验响应发送方及窗口身份。请求绑定会话 `instanceId`；目标窗口按稳定 webContents id 选择，不把命令随机发给焦点窗口。安装后的窗口关闭/切换行为仍需端到端验收。
3. 每次桌面启动生成会话凭证，安全存放与清理；只绑定本机并限制来源、Host、请求/响应大小、并发与执行时间。CLI/MCP 离线、未授权、过期会话返回同一错误语义；日志过滤密钥和原始大消息。
4. CLI workflow 中 `{ok:false}` 必须导致失败退出；重试仅用于声明可重试且幂等的动作。写入使用 request ID 去重并按内容绑定，不同内容复用 ID 必须失败。

**验收**：离线、无 token、错误 token、错误来源、超限、超时、重复写、窗口切换、重启都产生可预测结果；旧 CLI 能继续使用；无外部输入可执行任意 Renderer JavaScript。

### C. 数据发现、来源连接与有界读取

**前置**：B。**位置**：Player/MessagePipeline adapter、`aiControlCapabilities.ts`、`ai-contracts`。

1. 把数据源列表、状态、参数 schema、连接/打开文件迁入统一契约；连接动作返回连接票据与最终状态，异步建立失败不得报告成功。路径须规范化并受用户/权限策略约束。
2. 对 topic/schema 提供分页/搜索、字段类型、单位/语义来源、缺失 schema 的明确状态。真实结构优先于 topic 名称正则；推断必须标注置信度与依据。
3. 录制读取优先复用 `IterablePlayer.getBatchIterator()`；范围查询显式要求 topic、起止时间、上限，说明 receive/publish/业务时间基准。实时来源走显式订阅和短窗口采样，取消/超时/来源切换都退订。
4. 序列化处理循环引用、非法数字、深层嵌套、大数组、二进制；只返回图像/视频/点云大小、类型和可选摘要。截断原因逐条记录，不把被截断结果包装成完整样本。
5. 为不同播放器做来源能力矩阵：MCAP、Rosbag/DB3、Rosbridge/Foxglove live 与无数据状态；不支持范围迭代时返回 `UNSUPPORTED_BY_SOURCE`。

**验收**：安装客户端后可用 CLI 和 MCP 查真实 topic/schema、录制范围样本及实时最新值；取消、超时、来源切换不留下订阅；响应始终在 manifest 声明上限内。

### D. 诊断、证据与跨 topic 推理基础

**前置**：C。**位置**：diagnostics adapter、`ai-contracts`、用户帮助说明。

1. 定义可序列化 `EvidenceRef`：实例、来源修订、topic/schema/字段、时间基准/时间戳、值摘要、采样窗口、截断原因、可定位状态。结论与证据分开输出；来源变更后证据失效。
2. `topic.aggregate` 输出窗口、样本量、频率/间隔、延迟、乱序、缺失/stale；每个指标说明算法和不支持条件。`visibility.explain` 区分 topic 不存在、未订阅、无消息、字段/schema 不匹配、时间/TF 告警和面板隐藏；只把可验证项放入确定原因。
3. 增加跨 topic 对齐/比较的独立能力或组合流程：字段映射、单位换算、时间容差、采样/插值策略、缺失区间与事件窗口。先做真实 MCAP POC，再固定契约。不要把自然语言模型的判断写进底层确定性 adapter。
4. 为常见排障问题提供证据型 workflow：刹车规划与反馈、掉帧/延迟、摄像头或 3D 主题看不到。结果包含复核命令和时间定位信息。

**验收**：Agent 能给出附实际字段和时间戳的结论；跳转或复查能看到同一段数据；异常、无数据和无法判断三种结果可区分；跨来源或 seek 后旧证据不会误用。

### E. 播放、布局、面板与受控写操作

**实现进度（2026-09-18）**：布局计划外部写入已完成 `layout.plan → server receipt → layout.apply-plan` 关键闭环。主进程按计划内容哈希、短期 token 和 `planId` 校验，renderer 再校验 source/layout revision；应用内用户确认继续使用内部确认路径。其他 legacy 写端点仍在迁移矩阵中保持 planned，未伪装为已完成的统一 capability。

**前置**：B、C，诊断流程建议基于 D。**位置**：`aiLayoutPlanner.ts`、LayoutManager/CurrentLayoutProvider、PanelAPI、renderer adapter。

1. 将旧 playback、layout、panel、workspace 路由逐项迁入 registry 和统一 handler，保持旧 CLI 兼容。只读目录先行，写操作分别声明风险、前置状态、幂等性和回读结果。
2. 播放 seek/play/pause/speed 明确时间坐标、播放完成/到位条件与来源限制；状态回读而非仅返回 action 已发送。
3. 布局采用 `plan → validate → diff → confirm → apply → readback`。计划记录来源/布局修订；检查 topic、字段、panel type/config、重复 ID、脚本字段与过大布局；过期计划拒绝。默认新布局与覆盖当前布局的语义必须明确，并有失败恢复策略。
4. Panel 设置读取真实 live settings tree；只对可写字段提供稳定路径及类型。短时订阅与布局订阅分别管理。写动作执行后回读面板配置、实际订阅和可见状态。
5. CLI 先完成全部写流程；MCP 写工具在对应能力的确认机制、审计和真实客户端验收完成后逐项公开。`readOnlyHint` 等注解只是客户端提示，不替代服务端授权。

**验收**：坏字段、缺 topic、并发布局修改、重复 request ID、拒绝确认均不破坏当前工作区；确认后布局/订阅/播放状态能回读；CLI 与 MCP 对已开放的同一能力返回一致结果。

### F. MCP、Skill、SDK 与 Agent 工作流

**实现进度（2026-09-18）**：官方 SDK v2 stdio server、Skill、CLI、headless SDK facade 和生成 API reference 已接入同一 registry；MCP 只读工具按 `implemented + read` 暴露，写能力继续等待 E 的逐项审计。`server/discover` 目标版本固定为 `2026-07-28`。

**前置**：A–D 的只读能力稳定；写工具另依赖 E。**位置**：`packages/lichtblick-ai/`、`headless-sdk`、`ai-contracts/generated/`。

1. 将 MCP 做成安装后可启动的 stdio 服务，目标协议为 `2026-07-28`，实现采用官方 TypeScript SDK v2。严格实现 `server/discover`、JSON-RPC 错误、工具入参、取消和退出；stdout 只输出协议消息，日志写 stderr。`tools/list` 应反映**运行中客户端**可用的能力与来源条件，而不只看打包时 registry。
2. 对相同 capability，CLI/MCP/SDK 共享输入、输出、错误码和限制。只读工具可先开放；写工具按 E 的条件开放。M1/M2 暂不引入通用长任务协议；查询、采样和布局操作使用有界同步请求，截图、导出或长期订阅若确实需要再单独设计任务协议。
3. 提供一份核心 `SKILL.md`：先协商能力，再读来源和 schema，再取有界样本，基于证据推理；写入前读取 diff，写后回读；缺能力时解释或使用明确的兼容路线，不静默调用旧路由。CLI help、MCP tools、API reference 与 Skill 从 registry 派生或由校验脚本保证一致。
4. 交付可运行的 TypeScript SDK facade 和最小示例，不以接口声明充数；说明进程内 adapter 与通过本地客户端连接的边界。独立验证生成的 API reference 与用户文档版本匹配。
5. 至少用一个真实 MCP host 和一个 shell Agent 跑完整 MCAP 场景；分别记录调用序列、输出、资源使用和失败案例。

**验收**：外部 Agent 不打开 AI 面板即可完成取证和已开放的控制动作；MCP `tools/list` 与运行中 manifest 一致；结束 MCP/取消任务后无残留进程或订阅。

### G. 安装、跨平台和发布验收

**实现进度（2026-09-20）**：Linux `.deb` 的 extraResources、`postinst/prerm` CLI 链接、macOS `.pkg` 的 `preinstall/postinstall` CLI 链接、Windows NSIS 的 PATH 注册和 Skill/workflow 资源已存在；新增 `yarn ai:check-distribution` 对构建后的 CLI/MCP/Skill/manifest 做静态审计，桌面生产构建已通过。已在 `/Applications/Dviz.app` 的 macOS 安装实例上验证真实 MCAP、CLI、MCP `server/discover`、`tools/list`、`tools/call` 和有界 topic 读取；DMG/ZIP 不执行安装脚本，因此使用应用资源路径或手动创建命令链接。Windows 的安装器脚本已完成配置校验，仍需 Windows 主机完成 NSIS 安装、PATH、卸载和真实 MCP host 验收；`.deb` 仍需 Linux 构建机或完整 Linux Electron 归档。

**前置**：B 和 F 的对应只读/写入部分；可在 F 开发期间并行处理包装。**位置**：`package.json`、electron-builder、Linux maintainer scripts、安装资源和用户文档。

1. Linux `.deb`、macOS `.pkg` 与 Windows NSIS 安装后提供 `lichtblick-ai` CLI；DMG/ZIP 通过应用资源路径提供同一 CLI/MCP。CLI/MCP 当前仍依赖安装环境的 Node.js 运行时，Windows 安装器会检查并提示 Node.js 20+ 是否在 PATH 中。
2. Linux `.deb` 检查 `postinst/prerm` 创建、升级、卸载的链接及目标权限；给出 MCP 客户端启动命令，确保 CLI、MCP、Skill、manifest 版本一致。
3. 从干净虚拟机/容器安装正式产物，而非源码目录：启动客户端，运行 doctor、capabilities、topic/sample、一次受控写操作；配置真实 MCP 客户端并完成 `server/discover`、`tools/list`、`tools/call`。测试升级、重启、卸载和离线错误。
4. 用户帮助按 CLI/MCP 分别说明入口、示例、模型如何接入、数据/密钥边界、“为什么看不到”；feature 文档与 `source_paths` 同步。版本确定后按仓库规则制作对应发布页、生成版本列表并验收排序。

**验收**：每个宣称支持的平台都有安装产物、命令、MCP 配置示例和实测记录；无需面板；文档中的命令在对应安装包可复现。

### H. 高风险机器人操作与应用内体验（独立评审）

**前置**：A–G 稳定。此阶段不阻塞外部 AI 接入的首期交付。

- publish、service、参数写入和远程命令可能影响真实机器人：单独定义目标白名单、权限/会话授权、用户确认、速率与有效期、审计、失败恢复、模拟环境 POC；未通过评审不得进入 manifest。
- 不扩展应用内 `AiControl` 面板。CLI/MCP 的能力完成和安装验收不依赖该遗留面板；若要彻底删除面板实现，应先评估已有布局中 `AiControl` 节点的迁移或降级策略。
- 远程 MCP、多用户共享、云端索引、跨车队搜索须先明确认证、隔离、数据留存和部署需求，再立新任务；本计划不预设本机 stdio 可以直接改成远程服务。

## 7. 横向验收矩阵

交付顺序设置三个里程碑：**M1 外部只读取证**（A–D、F 的只读入口和 G 的只读安装验收）、**M2 外部受控操作**（E、F 的写工具和 G 的写入安装验收）、**M3 高风险扩展**（H 经单独评审）。每个里程碑都要有真实安装产物和数据来源记录；不能等 H 完成才交付前两阶段。

| 场景             | 必须观察到的结果                                                                  |
| ---------------- | --------------------------------------------------------------------------------- |
| 新安装、首次启动 | CLI doctor/manifest 可调用；MCP 配置后可 discover/list/call；无面板依赖           |
| MCAP 刹车异常    | 实际 topic/字段、时间范围、样本量和可复核证据；布局 diff、确认、应用和回读        |
| 实时数据源       | 有界订阅，超时/取消退订；不支持录制范围查询时明确报错                             |
| 图像/点云大消息  | 不返回原始大二进制，响应大小和截断信息符合 manifest                               |
| topic 看不到     | 已验证原因与待核查项分开；来源切换使旧证据失效                                    |
| 写操作失败       | 计划过期、坏配置、用户拒绝、重复请求不产生半成品布局                              |
| CLI/MCP 等价     | 相同 capability 的参数、数据、错误码、限制、退出/工具失败语义一致                 |
| 进程与安装       | 重启、升级、卸载、端口占用、窗口关闭、MCP 停止后状态可预测                        |
| 安全             | 无凭证、错误来源、超限请求受拒；密钥/大消息不进入日志；机器人外部副作用无默认权限 |

验收先做定向 `tsc --noEmit`、生成物静态校验、轻量 CLI/MCP smoke 和必要的最小端到端样例。遵守仓库规则：默认不运行 Jest，也不使用 CDP；只有用户明确要求才扩展。安装包和真实数据来源的行为不能由 mock 测试替代。

## 8. 文档、版本与交接规则

1. 开始每包前读仓库 `AGENTS.md`、`docs/INDEX.md`、本 feature 的 README/design/impl、本计划与迁移矩阵；核对当前 HEAD、工作区、目标平台和上包实际交付。先更新相关 feature 文档，再改代码。第三方 API、协议、播放器行为和 SDK 兼容性不确定时先做独立 POC，并把结论并入正式文档。
2. 每包提交应更新：registry/schema/handler → 生成 manifest/reference → CLI/MCP/Skill → 用户帮助 → 迁移矩阵/feature 文档。`source_paths` 必须指向真实源码；用户可见变化更新 `docs/user-guide/` 并保留 README 反链。
3. 最小校验：`packages/lichtblick-ai-contracts` 生成物一致、`yarn workspace @lichtblick/ai-contracts check:handlers`、定向 typecheck、CLI/MCP smoke、`bash scripts/check-feature-docs.sh ai-control`、`node scripts/check-user-guide-links.mjs`。改文档站内容时执行 `yarn docs:build`。版本发布确定后再更新 `docs/user-guide/releases/vX.Y.Z.md`、执行 `yarn release:notes` 与 `yarn release:notes:check`。
4. 需求完成后按仓库规则询问用户是否递增根目录 patch 版本；只有明确同意才修改，并与需求改动一起提交。不得自动 push、跨 worktree 提交或合并到主分支。
5. 每包交接记录必须列出：提交与改动文件、解决的问题、设计决定及 POC 链接/命令、已实现能力 ID/版本、安装平台实测结果、未完成项/风险、下一包依赖的接口与测试数据。不要用“任务完成”替代证据。

## 9. 给后续开发 AI 的任务模板

> 在当前 worktree 实施 `docs/features/ai-control/development-plan.md` 的任务【A/B/C/D/E/F/G/H】。目标是安装客户端后让外部 Agent 通过 CLI/MCP 使用完整 AI 能力，应用内面板不作为外部接入前提。先读仓库 `AGENTS.md`、`docs/INDEX.md`、AI Control README/design/impl/迁移矩阵和本计划，核对当前代码与上一包实际交付；更新该包的 feature 文档后再写代码。不确定的第三方 API/协议/播放器行为先在独立 POC 验证。保持旧 CLI 兼容，新增能力进入同一契约和 dispatcher。按本计划的完成判据运行定向 typecheck、脚本 smoke 与安装包/真实来源验收；默认不运行 Jest 或 CDP。交付时写清能力 ID、结果证据、剩余问题和下一包接口。遵守 worktree、提交、版本和发布规则，不自动 push 或合并。

## 10. 技术参考与待确认决策

- MCP 协议与 stdio：[官方 TypeScript SDK v2](https://ts.sdk.modelcontextprotocol.io/v2/)、[协议版本说明](https://ts.sdk.modelcontextprotocol.io/v2/protocol-versions)、[2026-07-28 迁移指南](https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28)。目标版本为 `2026-07-28`；该版本使用 `server/discover`，不再依赖 `initialize/initialized`。实施时仍需用真实客户端验证工具发现、调用、取消和错误语义。
- Electron 边界：[IPC 文档](https://www.electronjs.org/docs/latest/tutorial/ipc)、[安全建议](https://www.electronjs.org/docs/latest/tutorial/security)；外部请求经主进程到 Renderer 时需要验证发送方及暴露范围。
- 已定方案：`headless-sdk` 提供稳定协议 facade，runtime adapter 保持在 Renderer 内部；MCP 目标为 `2026-07-28` 和官方 TypeScript SDK v2；首期安装范围为自带运行时的 Linux `.deb`；多实例要求显式 `instanceId`；写操作由服务端校验 `planId`、revision 和 confirmation token；M1/M2 不引入通用长任务协议。实施细节与当前兼容限制同步写入 `design.md` 和 `impl.md`。
