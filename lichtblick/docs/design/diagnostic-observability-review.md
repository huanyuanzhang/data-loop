# StatusPanel、数据采集与 Overlay 方案评审

更新时间：2026-07-27

本文根据最近提交 `8b3bb92`、`0ad376b`、`8fc3a44`、`d11f101` 整理当前实现，并提出后端接口演进方案。评审重点是：哪些能力应该由前端保留，哪些业务事实必须由车端/后端计算，以及如何避免 StatusPanel、数据采集和 Overlay 继续依赖大量原始 Topic 的前端组合。

## 1. 评审范围：这三个能力分别是什么

这次评审涉及三个面向现场使用的能力。它们都在前端有对应 UI，但数据性质不同，不能用同一种方式接入。

| 能力 | 面向用户解决什么问题 | 当前前端看到的内容 | 主要数据性质 |
| --- | --- | --- | --- |
| StatusPanel | 快速判断车辆、系统和自动驾驶功能是否可用 | 分组状态、状态数量、原因、来源和详情 | 健康判定和诊断结论 |
| 数据采集 Panel | 现场开始/结束采集、打点，并查看板卡和磁盘状态 | 采集类型、控制按钮、主从板、录包、磁盘和触发点 | 实时控制和执行状态 |
| 3D Overlay | 在 3D 场景中同时查看定位、规划、控制和安全调试信息 | 文本字段、枚举、颜色、布局，以及前端组合的 Legacy Overlay | 单字段展示或跨 Topic 派生结果 |

### 本文的评审顺序

后文按同一顺序说明每个能力：

1. 当前前端已经实现什么；
2. 前端接下来还需要实现什么；
3. 后端需要提供什么接口和业务结果；
4. 最后对比哪些部分继续留在前端，哪些部分必须后端集成。

先说明能力和现状，再讨论接口边界，避免把“建议的后端 Topic”误认为已经存在的实现。

## 2. 最近提交与现状总览

| 提交 | 主要变化 | 当前状态 |
| --- | --- | --- |
| `8b3bb92` | 新增数据采集调试 Panel；订阅 `/record_bag_st`；通过 Foxglove WebSocket 发送控制命令 | UI 已完成，控制协议仍是临时 raw JSON |
| `0ad376b` | StatusPanel 方向调整，并增加/调整 3D Overlay 配置和布局 | 前端展示能力完成，后端派生接口尚未统一 |
| `8fc3a44` | StatusPanel 改为 schema-driven 的 `/vehicle/diagnostic_summary` | 单 Topic 方向正确，当前源码仍启用 mock |
| `d11f101` | 软件错误行去重 | 前端展示修正，不改变后端职责 |

### 当前整体数据流

```text
原始车辆 Topic
  ├─ StatusPanel：当前只消费 /vehicle/diagnostic_summary
  ├─ DataCollectionDebug：/record_bag_st + Foxglove raw command
  └─ Legacy Overlay：前端展开并组合多个原始 Topic

目标数据流
车端/后端
  ├─ /vehicle/diagnostic_summary    -> StatusPanel
  ├─ /vehicle/debug_overlay         -> Overlay
  ├─ /vehicle/traffic_control_state -> 3D/Overlay
  ├─ /vehicle/data_collection_state -> 数据采集 Panel
  └─ command + ack                  -> 数据采集控制
```

## 2.1 原来纯前端组合的实际方案

在 StatusPanel 改成单 Topic 之前，前端不是简单“读取几个字段”，而是在 Panel 和 3D Overlay 内维护了一套组合逻辑。下面先把这套旧方案的输入和计算列清楚，后面的后端接口就是对这些逻辑的替代和收敛。

### 旧版 StatusPanel：16 个 Topic + 前端规则

旧版 StatusPanel 在 `8fc3a44` 之前直接订阅以下 Topic：

```text
/diagnosis_output
/soft/master_heartbeat
/soft/master_heartbeat_output
/data_interface/chassis/vehicle_body
/map_mark_info
/localization/output
/perception/nn/fuod
/perception/em/obstacles
/pnc/planning
/pnc/control
/psc/state_output
/platoon/config
/hmi/vehicle_config
/app_version
/cpu_resmon
/software_error
```

前端具体使用方式如下：

| 前端展示项 | 原始 Topic/字段 | 前端组合或判定 |
| --- | --- | --- |
| OBU | `/diagnosis_output.diagnosis_out_obu_err` | `true` 直接判为故障，`false` 判为正常 |
| PBOX | `/diagnosis_output.diagnosis_pbox_flt` | 同上，布尔字段直接映射状态 |
| 域控心跳 | 两个 `/soft/master_heartbeat*` | Topic 存在且有消息即显示正常，并用最近消息间隔作为附加信息 |
| Canbus | `/data_interface/chassis/vehicle_body` | 只检查 Topic/消息是否存在，未做进程或数据健康判定 |
| Map | `/map_mark_info` | 只检查 Topic/消息是否存在 |
| Localization | `/localization/output` | 只检查 Topic/消息是否存在 |
| NN | `/perception/nn/fuod` | 只检查 Topic/消息是否存在 |
| EM | `/perception/em/obstacles` | 只检查 Topic/消息是否存在 |
| PNC | `/pnc/planning` + `/pnc/control` | 两个 Topic 有消息即显示数据流正常，未判断规划/控制功能是否可用 |
| 编队状态 | `/psc/state_output` + `/platoon/config` | 只展示数据流，失败原因和抑制码没有真实来源 |
| CPU | `/cpu_resmon.sys_master_cpu_usage` | `>=90` 预警，`>98` 故障，阈值写在前端 |
| 软件错误 | `/software_error.errors[]` | 前端计算数组长度；有记录时显示预警，但未做错误归因 |
| EBS/Control 车重 | `vehicle_body.vehicle_mass_kg` + `pnc/control.vehicle_mass` | 前端拼成一行对比展示 |
| 车辆配置 | `/hmi/vehicle_config.vehicle_length/weight` | 前端取字段并格式化 |
| 软件版本 | `/app_version.data` | 前端取字符串展示 |
| 启动、磁盘、EHPS、MRC、激活抑制等 | 不存在的 `__pending__` 虚拟 Topic | 前端用 pending 占位，不代表车端已经给出状态 |

旧版还使用最近两条消息的 `receiveTime` 计算消息间隔；Topic 不存在显示 pending，Topic 存在但没消息显示 warning。这个逻辑只能判断“前端有没有看到数据”，不能证明进程健康、数据正确或功能可用。

### 旧版数据采集：前端控制协议和状态再解释

数据采集不是多 Topic 诊断，但前端仍然承担了协议和字段解释：

- 采集类型固定写在 `DataCollectionDebug.tsx`：`All`、`Pnc`、`Em`、`MapCollect`、`Localization`、`DataRecord`、`Calib`；
- 前端发送 `startCollect`、`stopCollect`、`markPoint` 三种 raw JSON；
- 只订阅 `/record_bag_st`，自行读取 `record_st`、`hostname`、`disk_space`、`dist_free_space`、`current_bag_name`、`current_conf_name` 和 `trigger_point_list`；
- 通过 `hostname === "Master"` 判断主板，其余 hostname 都当成从板；
- `record_st`、`data_err_st` 和 `trigger_point_st` 由前端转换成运行/错误/空闲或完成文案；
- WebSocket 的 `sendRawMessage()` 没有命令回执，面板显示的“已发送”不等于车辆已经执行。

因此，数据采集的旧问题不是 UI，而是能力列表、状态定义、板卡身份和命令生命周期都藏在前端与临时协议里。

### 旧版 Legacy Overlay：按分组展开原始 Topic

#### Chassis Overlay

前端展开并订阅 11 个 Topic：

```text
/localization/output
/data_interface/chassis/chassis_info
/data_interface/chassis/vehicle_body
/psc/state_output
/perception/em/predictionleadervehicle
/v2v/localization/output
/sensorparam
/perception/em/lanes
/perception/nn/tlr
/perception/nn/tan
/perception/em/prediction
```

前端具体做了：

- 从 localization 读取 local/UTM 位姿、速度、加速度、时间戳和发布延迟；
- 从 PSM 的 `vehicle_pos` 和 lead vehicle ID 规则选择前车；
- 对 lead vehicle 做车辆坐标到 local 坐标转换，并处理 `2.535m` 的车头偏移；
- 维护自车和前车历史轨迹，按 `0.5m` 位移采样、保留 `50m` 窗口、寻找最近匹配点；
- 前端计算当前/最大/平均位置偏差、左右偏差、速度偏差；
- 从 chassis 和 vehicle body 读取车辆扭矩、转向、车重、拖挂和其他状态；
- 从 sensorparam 读取车辆 ID 和延迟；
- 从 EM lanes 读取来源/sequence，并配合 localization、TLR、TAN 显示红绿灯和收费杆状态；
- 用消息时间和当前接收时间做新鲜度/发布延迟判断。

其中 lead vehicle 选择、坐标变换、历史轨迹、最近点匹配和偏差统计都不是字段展示，而是业务计算。

#### Planning Overlay

输入 Topic：

```text
/pnc/planning
/localization/output
/perception/em/lanes
```

前端具体做了：

- 读取并翻译 scenario、stage、trajectory、lane change、lane borrow、turn signal、EPB、HORN 等枚举；
- 用 planning 的 `lane_id` 去 EM lanes 查 `max_speed_limit`，并缓存上一次限速；
- 取 localization 速度，使用固定 `THW=2.8s` 和 `safeDistance=10m`，结合 decision type 重算目标障碍物距离；
- 将 Planning `error_code` bitmask 按前端维护的 44 个错误名称解码；
- 用 planning 消息自身的时间戳和接收时间计算 pub delay。

限速匹配、目标距离重算、bitmask 字典和枚举翻译都需要与规划器版本和配置保持一致，不应由通用前端维护。

#### Control Overlay

输入 Topic：

```text
/pnc/control
/localization/output
/data_interface/chassis/chassis_info
/data_interface/chassis/vehicle_body
```

前端具体做了：

- 显示控制时间戳、发布延迟、目标 wheel torque、加减速度、EPB、静止制动和紧急制动；
- 从 localization 的 angular velocity 和 pitch 字段推导 yaw rate、pitch；
- 从 chassis_info 读取实际扭矩、实际转向；
- 拼接 control 估算车重和 EBS 车重；
- 读取 MPC 纵向误差、横向误差、速度误差、航向误差、matched kappa、matched acceleration 和 solver status；
- 将 control 的序号、版本和多个嵌套 debug 字段格式化成文本。

目标值、实际值和控制器结果分别来自不同 Topic，前端无法保证它们属于同一个控制周期。

#### Safety Overlay

输入 Topic：

```text
/pnc/safety_control
/pnc/safety_monitor
```

前端读取 risk type、risk level、制动/转向请求、减速度、sequence、error code 和 safety control 的目标障碍物信息，并根据 `risk_level > 0` 选择红色或橙色。风险等级、触发原因和状态有效性本身仍应由安全模块提供。

### 旧版 3D 红绿灯/收费杆：先找空间锚点，再匹配状态

3D 渲染链路也不是直接读取一个完整对象：

| 结果 | 空间锚点 | 状态来源 | 前端处理 |
| --- | --- | --- | --- |
| 红绿灯 | `/perception/em/lanes` 中 `roadmark_type=5` | `/perception/nn/tlr`，并结合 `/localization/output` | 找当前 lane、生成 anchor、关联颜色和有效期，再生成 3D marker/文字 |
| 收费杆 | `/perception/em/lanes` 中 `roadmark_type=301` | `/perception/nn/tan` | 生成 anchor、关联 `visible/raised`，再生成 3D marker/文字 |

这类实现适合验证可视化，但 `lane` 关联、位置关系、状态有效期和置信度属于感知/定位上下文。它们不应在每个前端消费者里重复组合。

## 2.2 旧方案的问题边界

从上述实际实现可以看到，旧前端方案同时承担了四种不同工作：

| 工作类型 | 旧前端做法 | 主要风险 |
| --- | --- | --- |
| 字段展示 | 读取单 Topic 字段并格式化 | 风险较低，可以保留 |
| 数据流监测 | 检查 Topic 是否存在、最近是否收到消息 | 只能证明链路，不代表业务健康 |
| 跨 Topic 组合 | 按当前缓存和 receiveTime 拼接多条消息 | 可能错周期、错版本、错对象 |
| 业务判定 | 阈值、枚举、bitmask、距离和历史统计 | 与车端规则重复，容易漂移 |

所以后面的新方式不是把所有东西都搬到后端，而是把后面三类工作从前端移出，只保留第一类展示工作。

## 3. StatusPanel 评审

### 3.1 当前前端实现

StatusPanel 当前只订阅 `/vehicle/diagnostic_summary`，通过 `sections[].items[]` 动态生成分组和项目。前端负责：

- 校验 `schema_version` 和消息基本结构；
- 将后端状态枚举映射成正常、预警、故障、待接入；
- 展示值、原因、详情、来源 Topic、字段、频率、延迟和更新时间；
- 统计各类状态数量；
- 处理 Topic 不存在、等待消息和 schema 无效三种接入状态。

当前代码仍有 `ENABLE_MOCK_DATA = true`，因此真实接入前必须关闭并删除 mock 数据。mock 只能用于 UI 预览，不能作为真实 Topic 缺失时的回退。

### 3.2 前端接下来要做什么

- 真实后端 Topic 接入后关闭并删除 mock 快照和 mock 开关；
- 继续按 `sections[].items[]` 动态渲染，不在前端硬编码车型字段、分组或诊断项目；
- 展示后端给出的状态、原因、依赖、来源时间和规则版本；
- 区分 Topic 未提供、Topic 等待消息、消息格式无效、数据过期和业务状态异常；
- 不恢复旧版从多个原始 Topic 推断车辆健康的逻辑。

前端只做 schema 基本校验、格式化和交互，不负责诊断规则。

### 3.3 后端需要集成什么

后端需要计算并发布：

- CPU、磁盘、心跳、进程和节点健康；
- 诊断错误码及错误码去重；
- Topic 断流、频率异常、延迟异常和数据过期；
- MRC、激活抑制、自动驾驶、编队等功能可用性；
- 状态优先级和最终 `normal/warning/fault/pending/stale/invalid` 语义；
- 每个状态的原因、依赖、来源时间和规则版本。

Topic 存在只能说明“数据接口存在”，不能说明模块健康。前端不能恢复旧版做法，例如：

- Topic 存在就显示正常；
- CPU 在前端硬编码 `90/98` 阈值；
- 从若干普通 Topic 推断 PNC、定位或感知功能正常；
- 缺失字段用 `0`、`false` 或上一次有效值代替；
- 在前端维护车型相关的诊断字段分支。

### 3.4 建议契约

现有 `VehicleDiagnosticSummary.proto` 可以作为基础，消息至少应包含：

```text
VehicleDiagnosticSummary
  header
  schema_version
  vehicle_id
  generated_at_us
  ruleset_version
  producer
  overall_status
  sections[]
    id / name / description
    items[]
      id / name / kind
      status / value / reason
      valid / updated_at_us
      sources[]
        topic / fields
        frequency_hz / latency_ms
        last_message_at_us
      dependencies[]
      details[]
```

后端应发布完整快照，而不是只发送变化项。新增诊断项目或分组时，只更新后端发布内容，不要求前端发布新版本。

## 4. 数据采集评审

### 4.1 当前前端实现

当前数据流如下：

```text
DataCollectionDebug
  ├─ subscribe /record_bag_st
  │    └─ 主板/从板、录包、磁盘和触发点状态
  └─ sendSocketMessage(JSON)
       └─ MessagePipeline
            └─ FoxgloveWebSocketPlayer
                 └─ FoxgloveClient.sendRawMessage()
```

当前命令：

```json
{"op":"startCollect","type":"All"}
{"op":"stopCollect"}
{"op":"markPoint"}
```

当前存在的问题：

- 采集类型在前端硬编码，后端能力变化需要同步改前端；
- 通过 `hostname === "Master"` 判断主板，其余全部归为从板；
- 没有稳定 `board_id` 和板卡角色字段；
- WebSocket 写入成功只代表消息发出，不代表命令被接受或执行完成；
- 没有 `request_id`、命令回执、拒绝原因、失败原因和幂等规则；
- `/record_bag_st` 与控制命令之间没有统一的操作关联；
- 离线播放或不支持 `sendSocketMessage` 的数据源无法使用控制功能。

### 4.2 前端接下来要做什么

- 将采集类型从后端 `capabilities[]` 动态生成，避免前端硬编码选项；
- 使用稳定 `board_id` 和 `role` 展示主板/从板，不再根据 hostname 猜测；
- 为每次操作生成并保存 `request_id`，展示接受、执行中、完成、拒绝和失败；
- 以状态 Topic 为最终事实，按钮点击只表示发起了请求；
- 无控制能力的数据源继续禁用按钮并明确显示原因。

前端保留按钮、表格、触发点展开和回执展示，不负责执行状态推断。

### 4.3 后端需要集成什么

建议新增 `/vehicle/data_collection_state`：

```text
DataCollectionState
  header
  schema_version
  generated_at
  overall_state
  capabilities[]
    type
    label
    can_start
    can_mark_point
  boards[]
    board_id
    role: MASTER / SLAVE
    state
    error_code
    error_reason
    bag_name
    config_name
    disk_total_bytes
    disk_free_bytes
    trigger_points[]
      id
      timestamp
      state
  active_request_id
```

控制接口至少支持：

```text
start(type, request_id)
stop(request_id)
mark_point(request_id)

ack:
  request_id
  command
  status: ACCEPTED / REJECTED / RUNNING / COMPLETED / FAILED
  error_code
  error_reason
  generated_at
```

优先使用 Foxglove service、ROS service/action 或明确的命令 Topic。如果阶段性继续使用 raw JSON，至少必须定义协议版本、`request_id`、命令类型、参数枚举、权限校验、幂等行为、回执和错误码。

最终采集结果以状态 Topic 为准，前端不能根据按钮点击结果或 WebSocket 发送结果推断“采集已开始”。

### 4.4 前端保留范围

- 采集类型选择和能力展示；
- 开始、结束、打点按钮；
- 主板/从板状态和磁盘表格；
- 触发点展开详情；
- 命令回执和失败原因展示；
- 不同数据源不支持控制时的禁用状态。

前端删除或降级的逻辑：硬编码采集类型、hostname 判断主从、根据发送成功推断执行结果。

## 5. Overlay 评审

### 5.1 可以继续留在前端的通用 Overlay

通用字段 Overlay 只从一个 Topic 的一个 message path 读取已存在事实，以下能力可以保留在前端：

- `raw/enum/both` 展示模式；
- 字段 label、行列、分组、位置、字体和显隐；
- 单字段格式化、单位展示和国际化；
- `severity`/`status` 到颜色和 icon 的视觉映射；
- 用户个性化布局和兼容旧 layout。

这类能力不产生新的业务事实，也不需要跨 Topic 时间对齐。

### 5.2 当前 Legacy Overlay 组合范围

| Overlay | 当前输入 Topic | 当前前端组合/推导 | 后端应提供 |
| --- | --- | --- | --- |
| chassis | localization、chassis、vehicle body、PSM、lead vehicle、V2V、sensorparam、EM lanes、TLR、TAN、prediction，约 11 个 | 定位/车辆/前车信息、历史偏差、交通灯和收费杆匹配、时效判断 | 同周期定位、lead vehicle、偏差统计、交通状态和有效性 |
| planning | planning、localization、EM lanes | lane 限速匹配、目标距离重算、枚举和 error bitmask 解码 | 最终限速、目标距离、决策类型、结构化错误和计算版本 |
| control | control、localization、chassis | 目标/实际值组合、yaw/pitch 推导、控制误差展示 | 同一控制周期的目标/实际值和控制器结果 |
| safety | safety_control、safety_monitor | 根据 `risk_level` 在前端选择颜色 | 风险等级、触发原因、有效性和状态 |

尤其不应继续在前端实现：

- lead vehicle ID 选择、坐标变换和历史轨迹匹配；
- 50m 历史窗口、0.5m 采样、均值/最大偏差统计；
- 通过 planning lane ID 去 EM lanes 查限速；
- 用固定 `THW`、安全距离和 decision type 重算障碍物距离；
- Planning error code bitmask 的业务解释；
- 使用 `receiveTime` 猜测不同 Topic 是否属于同一周期；
- 用 `risk_level > 0` 充当安全风险判定。

### 5.3 前端接下来要做什么

- 保留一个 Topic 一个字段的通用 Overlay 配置能力；
- 增加对后端 `debug_overlay` 分组、typed value、severity、validity 和 reason 的直接展示；
- 旧 `/__lichtblick/overlay/*` 与 `/debug_tool/*_overlay` 只作为兼容入口；
- 新增 Overlay 字段时优先通过后端消息和配置扩展，不再在 `legacyInfoOverlay.ts` 增加业务计算；
- 后端 Topic 不存在、字段无效或数据过期时，显示明确原因，不用默认值冒充有效数据。

### 5.4 后端需要集成什么：`/vehicle/debug_overlay`

建议一个消息按 group 组织 chassis、localization、lead_vehicle、planning、control、safety：

```text
DebugOverlay
  header
  schema_version
  calculation_version
  computed_at
  overall_quality: COMPLETE / DEGRADED / INVALID
  missing_inputs[]
  groups[]
    id
    title
    values[]
      key
      label
      raw_value          # 保留类型
      display_value      # 可选的人类可读值
      unit
      enum_name          # 可选
      severity
      valid
      invalid_reason
      source_topics[]
      source_timestamps[]
```

关键规则：

- 输入缺失必须明确为 `UNAVAILABLE`、`STALE` 或 `INVALID`，不能填默认值让前端猜；
- 每个派生值保留输入 Topic 和来源时间，方便联调和回放核对；
- `severity` 是后端语义，前端只映射颜色和 icon；
- `calculation_version` 用于解释不同车辆软件版本的计算差异；
- `missing_inputs` 要区分没录到、未收到、schema 不匹配和算法未输出。

### 5.5 后端需要集成什么：红绿灯和收费杆

红绿灯和收费杆不应只作为 Overlay 文本，因为 3D 也需要空间对象。建议后端发布：

```text
TrafficControlState
  header
  traffic_lights[]
    id / position / lane_id
    color / confidence / valid_until / source
  toll_gates[]
    id / position / lane_id
    visible / raised / confidence / valid_until / source
```

前端 3D 只渲染对象并处理过期隐藏，Overlay 读取同一状态，不再自行组合 EM lanes、定位、TLR 和 TAN。

## 6. 前端实现与后端集成对比

前面的章节分别说明了三个能力。下面把工作拆成两列，便于评审时判断任务归属。

| 能力 | 前端实现工作 | 后端集成工作 | 对比后的边界 |
| --- | --- | --- | --- |
| StatusPanel | 订阅一个汇总 Topic；动态渲染分组和项目；格式化值；显示状态、原因、依赖、来源和缺失情况；删除 mock | 汇总原始诊断、心跳、资源、错误、断流和功能状态；完成阈值、错误码、优先级和规则版本 | 前端展示诊断结论，后端生成诊断结论 |
| 数据采集 | 展示能力列表；发起命令；维护 request ID；展示回执和最终状态；处理不支持控制的数据源 | 提供状态 Topic；执行 start/stop/mark；校验权限和参数；返回接受、执行、完成、拒绝、失败 | 前端负责操作交互，后端负责真正执行和状态事实 |
| 通用 Overlay | 读取单 Topic 字段；配置 raw/enum、颜色、icon、行列、位置和字体 | 只需保证原始字段语义稳定 | 单 Topic 字段展示可以留在前端 |
| Legacy Overlay | 消费 `debug_overlay`；兼容旧 alias；布局和格式化；显示无效原因 | 完成跨 Topic 对齐、历史统计、ID/lane 匹配、错误码和业务规则 | 组合结果由后端生成，前端不再重算 |
| 红绿灯/收费杆 | 订阅对象数组；做 3D 渲染、过期隐藏和文本布局 | 生成位置、lane、状态、置信度、有效期和来源 | 后端提供空间事实，前端只渲染 |

从这个对比可以看出：前端工作不是减少到“什么都不做”，而是从业务计算转为稳定数据的展示、配置和交互；后端工作也不是简单转发原始 Topic，而是提供经过同周期计算、带有效性和来源信息的展示结果。

## 7. 后端开发清单

### P0：必须完成

| 交付物 | 验收要求 |
| --- | --- |
| `/vehicle/diagnostic_summary` 生产发布 | StatusPanel 可关闭 mock；状态、原因、来源、依赖和版本完整 |
| `/vehicle/debug_overlay` schema 和生产者 | chassis/planning/control/safety 不再依赖前端跨 Topic 组合 |
| `/vehicle/data_collection_state` | 有稳定板卡 ID、角色、能力、磁盘、录包、触发点和错误 |
| 数据采集命令与 ack | 可区分发送、接受、执行中、完成、拒绝和失败，并支持 `request_id` |

### P1：建议完成

| 交付物 | 验收要求 |
| --- | --- |
| `/vehicle/traffic_control_state` | 红绿灯/收费杆包含位置、lane、状态、置信度和有效期 |
| 派生 Topic 版本字段 | 包含 `schema_version`、`calculation_version`、生成时间和来源时间 |
| 缺失/过期/无效语义 | 能区分未录制、断流、算法未输出和 schema 不兼容 |

### 暂不要求

- 为每个 Overlay 字段拆一个 Topic；
- 将所有通用字段迁移成专用 Overlay schema；
- 立即删除旧 `/debug_tool/*_overlay` alias；
- 立即为旧录包做云端离线补算。若补算，必须标注计算者、输入完整性和计算版本。

## 8. 迁移顺序

1. 后端先生产发布 `diagnostic_summary`，前端关闭并删除 StatusPanel mock。
2. 后端发布 `data_collection_state` 与命令回执，前端替换 raw send、hostname 判断和发送成功提示。
3. 后端发布 `debug_overlay`，前端增加直接消费路径，与当前 Legacy Overlay 对照完整录包。
4. 后端发布 `traffic_control_state`，3D 和 Overlay 切换到结构化对象。
5. 新 Topic 与原始数据一起录制并稳定后，旧 alias 只保留兼容读取。
6. 删除 `legacyInfoOverlay.ts` 中的业务组合、历史统计和字段推导，不再继续扩展兼容层。

## 9. 对比后的结论

评审建议最终确认以下边界：

1. StatusPanel 的“健康/故障/待接入”是后端诊断结论，不由前端从 Topic 存在性推断。
2. Overlay 的通用字段读取、布局、颜色和格式化可以继续由前端实现。
3. chassis、planning、control、safety Legacy Overlay 的跨 Topic 组合和业务派生必须由后端提供接口。
4. 数据采集的按钮和状态展示可以由前端实现，但采集执行、权限、回执和最终状态必须由后端负责。
5. 红绿灯和收费杆要服务 3D，因此后端应提供结构化空间对象，不能只提供拼好的文本。
6. 不拆成大量字段 Topic，也不把诊断、调试和空间对象合并成一个没有频率边界的超级 Topic。

## 10. 评审验收问题

后端方案评审需要明确回答：

1. 每个字段的值、状态、原因和来源时间是否属于同一个计算周期？
2. 输入缺失、消息过期、算法未输出和 schema 不兼容是否可以区分？
3. 新增诊断项或 Overlay 字段是否不需要发布前端版本？
4. 派生 Topic 是否和原始数据一起录制，seek 后能复现同一结果？
5. 数据采集命令是否能区分“已发送”“已接受”“执行中”“完成”和“失败”？
6. 控制命令是否有权限校验、幂等规则和错误码？
7. 当后端 Topic 不存在时，前端是否明确显示“数据未提供”，而不是推断正常？

## 11. 相关现有实现文档

以下文档继续保留为实现细节和历史契约，但本文件是本次方案评审的唯一入口：

- [StatusPanel 契约](../features/cece/diagnostic-summary-contract.md)
- [数据采集当前实现](../features/data-collection-debug/README.md)
- [3D Overlay 当前实现](../features/three-dee-info-overlay/README.md)
