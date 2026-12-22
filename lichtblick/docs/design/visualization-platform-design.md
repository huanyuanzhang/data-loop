# 可视化平台总体设计

更新时间：2026-07-22

本文是 Lichtblick 当前可视化工作的总体设计入口。它把已有的项目改动、当前数据链路、Overlay/诊断边界和后续配置化方向融合在一起，面向产品、测试、车端、云端、仿真和使用者，不要求读者先理解代码。

相关附录：

- 当前项目具体改了什么，见 [项目改动总台账](./project-change-inventory.md)。
- 当前输入、Player、schema、Converter 和 Panel 如何连接，见 [当前架构与数据流](./architecture.md)。
- 当前 Overlay 和调试信息为什么应该由后端直接给 Topic，见 [Overlay 与调试信息边界](./overlay-diagnostics-boundary.md)。

## 一、总体结论

可视化平台不应该把车端、云端没有提供的事实在前端“猜出来”。总体上分成三层：

1. **事实数据层**：车端/仿真端生成车辆、感知、规划、控制、诊断、标定和录制事实；云端保存、检索和管理任务。
2. **展示数据层**：车端或后端把需要跨 topic 同步、业务判定、阈值、状态机和历史统计的结果生成稳定 Topic；云端可以离线补算，但必须标记来源和版本。
3. **可视化层**：前端接入文件/实时流，解码 schema，订阅展示 Topic，根据用户配置组织 Tab、Panel、Overlay、icon、颜色、单位和布局。

最重要的边界是：

| 问题 | 应由谁回答 |
|---|---|
| 车辆现在是否真的故障、是否健康 | 车端/后端诊断 Topic |
| 规划为什么做出这个决策、前车偏差是多少 | 车端/后端调试 Topic |
| 红绿灯/收费杆在哪里、状态是什么、置信度多少 | 车端/后端空间对象 Topic |
| 一个字段放在哪、用什么颜色、icon 和布局 | 前端配置 |
| 用户看哪些信息 | 用户/角色/布局配置 |
| 录制、停止、打标、兴趣时间段是否成功 | 任务系统和车端执行状态 |

## 二、目标总体架构

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ 事实生产端：车端 / 仿真端                                                │
│ 传感器、底盘、定位、感知、规划、控制、诊断、标定、录制                    │
└───────────────┬──────────────────────────┬──────────────────────────────┘
                │实时数据                    │录制数据
                ▼                            ▼
┌────────────────────────┐       ┌──────────────────────────────────────┐
│ bridge / data socket    │       │ MCAP / EBAG / Bag / DB3 / ULog         │
│ Foxglove WS / Rosbridge│       │ 本地文件、云端文件、仿真文件            │
└───────────────┬────────┘       └──────────────────┬───────────────────┘
                └────────────────────┬─────────────┘
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Lichtblick 数据接入与回放层                                               │
│ DataSourceFactory → Worker → Player → 时间线/Seek/订阅/缓存               │
└────────────────────────────────────┬────────────────────────────────────┘
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ 展示数据契约层                                                            │
│ schema 解码 · alias · UserScript · Message Pipeline · Converter           │
│ 后端直接给出的 debug_overlay / diagnostic_summary / traffic_control_state │
└────────────────────────────────────┬────────────────────────────────────┘
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ 可视化配置与组件层                                                        │
│ DataBinding · DisplayRule · IconRegistry · VisibilityProfile · Components  │
└────────────────────────────────────┬────────────────────────────────────┘
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ 视图组合层                                                                │
│ Tab · Panel · Overlay · 3D Renderable · Plot · Image · Map · Status · Raw  │
└────────────────────────────────────┬────────────────────────────────────┘
                                     ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ 云端协作与任务层                                                          │
│ 账户/权限 · 布局共享 · 录制任务 · 兴趣时间段 · 打标 · 历史检索 · 审计      │
└─────────────────────────────────────────────────────────────────────────┘
```

这套架构的关键不是把所有数据都转换成一种格式，而是把“事实、展示数据、展示规则、视图组合、任务操作”分开管理。

## 三、数据层和可视化层的划分

### 1. 必须由车端/仿真端生成的数据

- 车辆真实状态：底盘、速度、转向、制动、档位、车重、硬件状态。
- 算法事实：定位、感知障碍物、车道、红绿灯识别、规划、控制、安全模块输出。
- 算法上下文：同一周期的输入、时间戳、版本、配置、置信度和错误原因。
- 标定事实：内参、外参、frame 关系、标定版本和标定质量。
- 进程和设备事实：心跳、进程、CPU、内存、磁盘、硬件、启动、抑制和 MRC。
- 录制事实：录制开始/停止、文件、时间范围、任务 ID、写盘状态。

### 2. 应由车端/后端生成的展示数据

这些数据不是原始传感器事实，但需要跨 topic、跨时间或业务规则，前端不应该重算：

| 展示数据 | 建议 Topic | 当前前端问题 |
|---|---|---|
| Chassis/Planning/Control/Safety 调试信息 | `/vehicle/debug_overlay` | 当前从多个 topic 拼接，缺数据时可能出现默认值或错误关联 |
| 车辆健康诊断 | `/vehicle/diagnostic_summary`，或扩展 `/diagnostics` | 当前 StatusPanel 依据 topic 存在性、最近消息和少量阈值猜测 |
| 红绿灯/收费杆空间状态 | `/vehicle/traffic_control_state` | 当前前端从 EM lanes、定位、TLR/TAN 做 lane match |
| 录制任务状态 | `/vehicle/recording_status` | 当前任务系统协作尚未形成闭环 |
| 兴趣时间段/标注结果 | 云端 Annotation API + 可选事件 Topic | 前端可以选择时间，但保存、审核、版本和权限应在云端 |

### 3. 可以由前端处理的数据

- schema 解码和历史类型兼容；
- topic alias、Message Path 字段读取和用户脚本；
- 原始消息到标准 Panel schema 的展示转换；
- 坐标树消费、图像配准和 Panel 所需的轻量格式适配；
- 单 topic 字段的格式化、单位、语言、时区；
- `severity/status/icon_key` 到颜色、icon、组件样式的映射；
- 用户可见字段、Tab、Panel、Overlay 和布局的个性化；
- 过期对象的隐藏，但过期判定应优先使用后端给的 `valid_until`/`stale_after`。

### 4. 前端不应该做的事情

- 根据 topic 是否存在推断模块正常；
- 缺字段时用 `0`、`false` 或旧值当作当前值；
- 用多个 topic 的 receive time 猜测同一算法周期；
- 自己选择领航车、匹配规划限速、重算障碍物决策距离；
- 自己维护安全阈值、业务状态机、错误码 bitmask 和风险判定；
- 把前端合成结果伪装成车端权威 topic。

## 四、哪些需求应该是单独 Tab

Tab 是一个工作目标和一组相关 Panel 的容器，不是每一个字段都建一个 Tab。判断规则：

- 有独立使用目标和使用人群；
- 需要多个 Panel 联动；
- 需要独立的默认布局、信息开关和权限；
- 进入后通常会连续使用一段时间；
- 数据量、刷新频率或操作流程与其他视图明显不同。

| Tab | 目标人群 | 推荐 Panel | 是否独立 Tab | 原因 |
|---|---|---|---|---|
| Vehicle Health | 运维、测试、车辆使用者 | `StatusPanel`、Diagnostic Summary、SensorFrequency、TopicGraph | 是 | 有独立的健康判断和数据完整性目标 |
| Drive / Chassis | 车辆测试、控制人员 | 3D、Chassis Overlay、Plot、Image、Map | 是 | 需要车辆状态、定位、前车和控制量联动 |
| Perception | 感知算法、测试人员 | 3D、Image、SensorFrequency、Raw | 是 | 数据量和图层较大，关注感知结果核对 |
| PNC / Planning | 规划控制人员 | Planning Overlay、Control Overlay、Plot、DynamicCharts、3D | 是 | 需要规划、控制、安全、曲线和轨迹联动 |
| Camera / Sensor | 传感器、标定人员 | Image、DirectH265Video、3D Image、TF/CameraInfo、频率 | 是 | 关注解码、内外参、帧率和投影 |
| Recording / Annotation | 测试、数据运营 | Recording Task、Timeline、Annotation、History | 是 | 包含下发任务、选择区间、提交和审核流程 |
| Topic / Raw Data | 开发、数据分析 | Topic List、Raw Messages、Table、State、Schema | 可独立，也可作为工具 Tab | 更像通用数据工具，不绑定某一业务域 |
| 单个信息块 | 所有人 | ValueRow、StatusBadge、IconStatus、Metric | 否 | 只是 Panel/Overlay 组件，不需要独立工作区 |

当前 `Tab` Panel、默认布局和多个专用 Panel 已经具备基础能力，但上表的业务 Tab 仍需要形成正式的产品布局和角色配置。

## 五、信息开关、个性化和角色视图

### 1. 配置对象

建议把“看什么”与“怎么显示”分成独立配置：

```text
VisualizationProfile
  id / name / owner / version
  audience: operator | test | perception | pnc | calibration | developer
  tabs[]
    id / visible / order / defaultLayout
    panels[]
      id / type / visible / size / config
  information[]
    key / visible / collapsed / priority
  dataSources[]
  permissions[]
```

### 2. 配置优先级

```text
系统安全必显
  > 组织/项目默认
  > 角色模板
  > 车辆/车型模板
  > 用户个人配置
  > 当前会话临时开关
```

安全相关故障、数据缺失和版本信息不能被普通用户关闭；普通调试字段、图层、icon 和 Raw 字段可以个性化。

### 3. 开关的三种范围

- **Tab 开关**：是否出现整个工作区；适合按角色隐藏不相关业务。
- **Panel/图层开关**：是否显示 3D 障碍物、车道、红绿灯、收费站、预测轨迹等。
- **字段开关**：Overlay/Status/详情中的单项信息；适合降低信息密度。

开关的保存位置应区分：系统默认、组织共享、角色模板、个人配置和临时会话。布局升级时只迁移已知 key，未知配置保留但不强行覆盖。

## 六、Icon 配置化设计

Icon 不应该直接散落在 Panel 代码中。前端维护一个可配置的语义 Icon Registry：

```text
IconDefinition
  iconKey: traffic-light | toll-gate | brake | warning | stale | recording
  asset: SVG / PNG / emoji / built-in icon
  darkAsset / lightAsset
  ariaLabel
  defaultColor
  allowedStatuses[]
  version
```

数据 Topic 只传语义 `icon_key`，例如 `traffic-light`、`toll-gate`、`recording`，不传图片 URL，也不把 emoji 写死在数据里。前端根据主题、端类型和状态选择具体资源。

配置优先级：

```text
产品内置 Icon
  → 项目/组织 Icon 覆盖
  → 车辆或业务主题覆盖
  → 用户主题覆盖
```

必须有 fallback icon、缺失资源提示、暗色/亮色主题和无障碍文本。新增一个 icon 只需要添加资源和配置，不需要修改业务 Panel 代码。

## 七、数据阈值和分段函数配置化

### 1. 展示规则模型

```text
DisplayRule
  id / version / fieldKey
  inputType: number | boolean | enum | string
  unit
  missing: unavailable | stale | hide | default
  cases[]
    when: < 90
    label: normal
    severity: normal
    color: green
    iconKey: ok
  defaultCase
```

例如 CPU 展示规则：

```text
< 90       → 正常 / green
90 ≤ x ≤ 98 → 预警 / yellow
> 98       → 故障 / red
缺失/过期   → 无法判定 / gray
```

### 2. 阈值放在哪里

- **业务安全阈值**：车端/后端计算并写入 `severity/status`，前端不重算。
- **纯展示阈值**：例如柱状图颜色、字体大小、视觉等级，可以前端配置。
- **临时分析阈值**：个人可修改，但必须显示“当前为个人阈值”，不能覆盖权威状态。

所有规则要有单位、版本、边界包含关系、缺失/NaN/过期行为和来源。数值比较不能只靠字符串规则。

## 八、Topic 中字段的提取和绑定

通用 Panel/Overlay 使用 `DataBinding`，把数据来源和展示方式分开：

```text
DataBinding
  topic
  schema
  path: local_localize_result.velocity_in_vehicle.x
  valueType: number
  timestamp: receiveTime | headerStamp | messageTimestamp
  transform: none | unit | enum | number | duration | expression
  missingPolicy: unavailable | hide | fallback
  displayRuleId
  iconRuleId
```

可直接绑定：

```text
topic: /cpu_resmon
path: sys_master_cpu_usage
valueType: number
displayRuleId: cpu-health-v1
```

也可绑定后端派生字段：

```text
topic: /vehicle/debug_overlay
path: groups[planning].values[target_distance]
```

绑定层负责 schema 校验、字段不存在提示、类型转换失败提示、时间戳选择和单位格式化；不负责跨 topic 业务计算。复杂表达式必须明确标记为“前端临时派生”，不能伪装成后端事实。

## 九、信息覆盖层组件化

整页 Overlay 不应该是一个不可拆分的大字符串，而应由组件树组成：

```text
InfoOverlay
  OverlaySection
    OverlayRow
      Label
      Value
      Unit
      StatusBadge
      IconStatus
      SourceTrace
    Metric / Trend
    MissingDataNotice
```

组件职责：

| 组件 | 作用 | 数据来源 |
|---|---|---|
| `ValueRow` | 标签、值、单位、格式化 | DataBinding |
| `StatusBadge` | 正常/预警/故障/过期/未知 | severity/status |
| `IconStatus` | 红绿灯、收费站、制动等语义图标 | iconKey + IconRegistry |
| `Metric` | 当前值、最大值、均值、趋势 | 后端 summary 或 Plot 数据 |
| `SourceTrace` | 来源 topic、时间、版本 | source metadata |
| `MissingDataNotice` | 缺失、过期、schema 不匹配 | validity + reason |
| `DebugGroup` | planning/control/safety 分组 | `/vehicle/debug_overlay` |

当前可复用的配置化 Overlay item、Panel settings tree 和 Tab 能作为第一版基础；Legacy Overlay 应逐步转换成上述组件树，而不是继续输出一段拼接字符串。

## 十、与任务系统协作

可视化只负责发起任务和展示状态，不负责实现录制、保存、审核和权限。

### 1. 录制任务

```text
前端 Recording Tab
  → 云端 RecordingTask API / bridge service
  → 车端执行 start/stop recording
  → /vehicle/recording_status
  → 云端保存文件、时间范围、任务 ID、错误和审计
```

任务至少要有：`taskId`、`vehicleId`、`source`、`requestedBy`、`start/end`、`status`、`error`、`artifactIds`、`createdAt`、`updatedAt`。命令要支持幂等、超时、重试、取消和权限校验。

### 2. 兴趣时间段和打标

- 前端在 Timeline 中选择起止时间、topic、标签、备注和截图/证据；
- 前端提交 `AnnotationTask`，云端生成版本化记录；
- 录制时间段保存为引用，不复制大文件；
- 支持草稿、提交、审核、驳回、修订和审计；
- 仿真端和车端可以回传事件，但不能直接绕过云端权限修改正式标注。

### 3. bridge 实时操作

Publish、CallService、Parameters、Teleop 适合做实时操作入口；录制任务、标注和审计应使用任务系统，不应只依赖一个临时 WebSocket 调用。

## 十一、车端、云端、仿真端的整体架构

| 环境 | 主要职责 | 适合生成的数据 | 可视化形态 |
|---|---|---|---|
| 车端实时 | 产生事实、业务派生、健康检查、实时操作 | 原始 topic、debug_overlay、diagnostic_summary、traffic_control_state、recording_status | Desktop/Web 实时 Panel、Overlay、3D |
| 车端离线 | 录制完整结果，保证可回放 | 原始数据 + 派生 Topic + schema/version | Desktop/Web 回放、Seek、性能分析 |
| 仿真端 | 产生仿真事实和仿真任务状态 | 仿真 topic、scenario、ground truth、annotation event | 仿真专用 Tab、3D、Plot、对比视图 |
| 云端 | 保存、检索、权限、任务、标注、离线补算 | 文件、Topic 索引、任务状态、标注、配置版本 | Web 工作台、历史检索、任务和审核页面 |
| 前端 | 接入、展示、个性化和交互 | 不生产权威业务事实 | Tab、Panel、Overlay、Raw、Layout |

云端离线补算的数据必须标明 `computed_by=cloud`、输入范围、软件/规则版本和完整性，不能与车端原始计算混为一谈。

## 十二、优化工作分层

### P0：正确性和责任边界

- 车端发布 debug_overlay、diagnostic_summary 和 traffic_control_state；
- 前端删除 topic 存在即正常、默认值冒充当前值和跨 topic 业务重算；
- 明确 schema、时间、来源、validity、计算版本；
- 保证派生 Topic 随录制文件保存。

### P1：数据接入和订阅性能

- EBAG Range/lazy index、MCAP/DB3 Worker 和缓存继续治理；
- Panel 只订阅需要的 topic 和字段；
- UserScript、MessagePipeline 和 Converter 做采样、裁剪和缓存；
- Raw Messages 完成 Virtual 迁移。

### P2：3D 和图像渲染性能

- 过期 topic 及时清理；
- Geometry、texture、model 和实例化 mesh 复用；
- 高密度点云、OCC、轨迹和图像使用分层采样；
- Native H265 按端选择解码路径。

### P3：平台化和协作效率

- Icon、DisplayRule、DataBinding、VisibilityProfile 进入配置中心；
- Tab/Panel 模板可以按角色和车型复用；
- 任务、标注、历史检索和审计闭环；
- AI Control/插件提供受权限控制的自动化入口。

每项优化都要记录：当前指标、目标指标、数据集/场景、资源消耗、用户可见收益和回归风险。

## 十三、Foxglove/Lichtblick 插件能做什么

| 插件能力 | 适合做什么 | 不适合替代什么 |
|---|---|---|
| 自定义 Panel | Status、业务看板、地图、动态曲线、专用 Overlay | 车端事实和云端任务系统 |
| Message Converter | 自定义 schema → 标准 3D/Image/Plot schema | 修复错误的车端数据定义 |
| Data Source / Player | 新录制格式、实时 bridge、云端文件入口 | 业务诊断权威计算 |
| Settings Tree | Panel 的信息开关、DataBinding、阈值和布局配置 | 全局权限和审计策略 |
| Publish / CallService | 下发消息、服务调用、实时参数和遥操作 | 录制任务最终一致性和审核 |
| Layout / Panel API | 创建 Panel、修改配置、复用工作区、AI/CLI 编排 | 跨系统任务状态存储 |
| 自定义渲染器/Renderable | 车辆、障碍物、红绿灯、收费杆、轨迹、OCC | 生产权威空间状态 |

插件的推荐边界：

- 插件消费稳定 Topic 和配置，不在每个插件里重复定义业务规则；
- 插件产生的虚拟 topic 必须标识 `derived_by=frontend/plugin`；
- 插件可以提供展示、交互和轻量转换，但不能把缺失数据补成“正常”；
- 权限、任务、标注和审计通过平台服务完成，插件只调用受控 API；
- 插件配置应进入 Panel settings tree 和布局版本迁移体系。

## 十四、落地顺序和验收标准

1. 定义 `DebugOverlay`、`DiagnosticSummary`、`TrafficControlState`、`DataBinding`、`DisplayRule`、`IconRegistry` 和 `VisibilityProfile` 的 schema。
2. 车端并行发布新 Topic，旧 topic 不删除，且随录制保存。
3. 前端新增直接消费后端 Topic 的组件化 Overlay 和 StatusPanel。
4. 建立 Drive、Perception、PNC、Health、Camera、Recording/Annotation 等 Tab 模板。
5. 接入角色/用户配置、icon 配置、阈值配置和字段绑定配置。
6. 建立任务 API、bridge 命令、Recording/Annotation 状态和云端审计。
7. 旧 Legacy Overlay 只读兼容，不再增加新的前端业务组合逻辑。

验收时至少检查：

- 完整输入、缺失输入、过期输入和 schema 不兼容时，状态是否明确；
- 车端实时、车端录制、仿真录制和云端回放是否一致；
- 个人信息开关是否不会隐藏安全必显状态；
- icon、阈值和字段绑定是否不改代码即可调整；
- 任务重复下发、超时、取消、失败和审核是否可追踪；
- 原始 Topic、后端派生 Topic 和前端临时派生是否能区分来源。

## 十五、最终判断标准

需要回答“事实是什么、算法为什么这样做、状态是否真的成立”的内容，由车端/后端提供 Topic。

只需要回答“显示什么、放在哪里、用什么颜色/icon、谁能看到”的内容，由前端配置和组件完成。
