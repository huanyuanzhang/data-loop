# Overlay 与调试信息：从前端组合到后端 Topic

更新时间：2026-07-22

本文专门回答一个架构问题：**当前 Overlay、PNC 调试信息和车辆状态诊断是怎样由前端组合出来的，哪些组合不应该继续放在前端，以及后端应该直接提供什么。**

## 一、结论

当前前端已经能够把多个 topic 拼成一块看起来完整的调试信息，但这种结果不等于事实。只要某个输入 topic 没有录制、schema 版本不一致、时间不同步、字段缺失或消息延迟，前端就可能出现以下问题：

- 把“没有收到数据”显示成“正常”；
- 用默认值 `0`、`false` 或上一次有效值继续显示，造成假数据；
- 用错误的 lead vehicle、lane id 或消息时间计算偏差；
- 交通灯、收费杆、规划限速和安全状态互相错配；
- 同一套枚举、阈值和状态机在车端与前端各维护一份，版本逐渐漂移。

因此建议调整为：

1. **Overlay 页面**：车端/后端直接生成一个结构化的 `/vehicle/debug_overlay` topic，前端只订阅和展示。
2. **车辆诊断页面**：车端/后端直接生成一个 `/vehicle/diagnostic_summary` topic；也可以先复用标准 `/diagnostics`，但状态聚合、依赖缺失和健康判定应由后端给出。
3. **红绿灯/收费杆 3D 状态**：由车端/后端直接发布带位置、状态、置信度和有效期的结构化 topic；前端不再自行匹配 lane、定位和识别结果。

这里的“一个 topic”应理解为**一个展示域一个稳定 topic**。不建议把每个字段再拆成几十个 topic，也不建议把高频调试数值、低频健康状态和 3D 空间对象强行塞进同一个无边界的大 JSON。

## 二、当前前端实际在组合什么

### 1. 通用配置化 Overlay

通用 Overlay 本身是前端展示能力，配置包含：

- `topic + message path`：从一个消息中读取某个字段；
- `raw / enum / both`：显示原始值、枚举值或两者；
- `colorMode`、fallback color 和 value-to-color rules；
- 行、列、分组标题、字体、位置和显隐开关。

这部分可以继续保留在前端，因为它不产生新的业务事实，只是把一个已存在 topic 的字段放到画面上。前端需要做的只是字段读取、格式化、icon 映射和布局。

### 2. Legacy chassis Overlay

当前别名：

- `/__lichtblick/overlay/chassis`
- `/debug_tool/chassis_overlay`

前端依赖以下输入：

`/localization/output`、`/data_interface/chassis/chassis_info`、`/data_interface/chassis/vehicle_body`、`/psc/state_output`、`/perception/em/predictionleadervehicle`、`/v2v/localization/output`、`/sensorparam`、`/perception/em/lanes`、`/perception/nn/tlr`、`/perception/nn/tan`、`/perception/em/prediction`。

当前显示内容包括：

- 定位时间、发布延迟、lane id、经纬度、local/UTM 位姿、全局定位状态、速度和加速度；
- 车辆拖挂、HNP、IptsFuncModeReq；
- PSM 状态、车辆 ID、目标速度、THW 和时间戳；
- 领航车或 V2V 车辆的位姿、速度、加速度、扭矩、消息来源、转向灯、拖挂状态和 maneuver；
- 前车与自车的历史轨迹偏差：最大/平均位置偏差、最大/平均速度偏差、当前偏差；
- sensorparam 的 car id 和 delay；
- EM lane 来源和 sequence；
- 红绿灯颜色及 lane id；
- 收费站是否在 plaza/lane、栏杆是否可见/抬起。

其中“前车偏差”不是简单字段展示，而是前端在 `legacyInfoOverlay.ts` 中维护历史轨迹、选择领航车、坐标转换、最近点匹配、横向符号、累计均值和最大值。它依赖 localization、lead vehicle、PSM 的车辆位置和消息时间同时正确。

### 3. Legacy planning Overlay

当前别名：

- `/__lichtblick/overlay/planning`
- `/debug_tool/planning_overlay`

依赖 `/pnc/planning`、`/localization/output`、`/perception/em/lanes`。当前前端显示：

- IPTS function mode、Planning pattern/platoon mode；
- timestamp 和 pub delay；
- platoon 的 THW、speed difference、inter distance、是否同车道、是否阻塞；
- scenario、stage、trajectory、目标/当前 lane id；
- replan、lateral shift、lane change、lane borrow；
- turn signal、emergency light、EPB、HORN；
- target speed 和通过 planning lane id 匹配出的 speed limit；
- 第一个 obstacle decision 的目标 id、距离和决策类型；
- estop、version 和 error code。

这里至少有三类前端推断不应继续由前端负责：

- 用 `planning.lane_id` 去 EM lanes 查限速；
- 用固定 `THW=2.8s`、`safeDistance=10m` 和 decision type 重新算目标障碍物距离；
- 把 error code bitmask 解释成 40 多个 Planning 错误名称。

### 4. Legacy control Overlay

当前别名：

- `/__lichtblick/overlay/control`
- `/debug_tool/control_overlay`

依赖 `/pnc/control`、`/localization/output`、`/data_interface/chassis/chassis_info`、`/data_interface/chassis/vehicle_body`。当前前端显示或推导：

- control 时间戳和发布延迟；
- 目标/实际 wheel torque、加减速度、补偿制动、EPB、静止制动、紧急制动；
- 从 localization angular velocity 和 euler_ypr 推导 yaw rate、pitch；
- gear、目标/实际 steering、steering offset；
- control 估算车重和 EBS 车重；
- MPC 的纵向误差、横向误差、速度误差、航向误差、matched kappa、matched acceleration 和 solver status；
- sequence number 和 version。

实际控制效果、车辆反馈和控制器求解状态最好由 control 后端在同一计算周期内给出，前端只显示。否则不同 topic 的接收时间差会让“目标值”和“实际值”看起来属于同一帧，但实际上并不属于同一控制周期。

### 5. Safety Control / Safety Monitor / Safety Guardian Overlay

当前别名分别只依赖 `/pnc/safety_control`、`/pnc/safety_monitor` 和 `/pnc/safety_guardian`。前端显示 risk type、risk level、制动/转向请求、减速度、sequence、error code，以及 safety control 的目标障碍物、距离和 `d_min`；safety guard 拆为独立两列卡片：报警列遍历 `alarms` 的实际字段并展示激活标志，控制列展示紧急制动/转向、减速度与转向请求，与 Safety Control / Safety Monitor 并列且互不影响。

这部分已经比 chassis/planning/control 更接近后端 topic，但风险等级、触发原因和是否有效仍应由安全模块直接给出。前端根据 `risk_level > 0`（safety control/monitor）或报警/紧急标志（safety guardian）选择红色/橙色，只能作为视觉映射，不能成为风险判定逻辑。

### 6. StatusPanel：车辆诊断中心

StatusPanel 当前订阅约 16 个 topic：

`/diagnosis_output`、两个 master heartbeat、vehicle body、map、localization、NN、EM obstacles、planning、control、PSM、platoon config、vehicle config、app version、CPU 和 software error。

前端当前做了：

- 用 topic 是否存在区分“待接入”；
- 用最近两条消息计算接收间隔；
- OBU/PBOX 从诊断布尔字段判故障；
- CPU 使用率用 `>98` 故障、`90–98` 预警；
- EBS 车重和 Control 车重并列展示；
- 软件错误数组计数；
- Canbus、Map、Localization、NN、EM、PNC 只按“有 topic/有消息”显示数据流正常；
- 9V5R3L、EHPS、磁盘、启动状态、激活抑制、MRC 等暂时用 pending 占位。

这不是完整的车辆健康判定。尤其是“topic 有消息”只能证明数据流存在，不能证明进程健康、数据正确或功能可用。当前代码中部分正常/预警状态只是为了让界面有可解释的占位，不应作为车辆安全结论。

## 三、哪些逻辑必须移到车端/后端

| 当前前端逻辑 | 为什么前端不适合负责 | 后端应直接提供 |
|---|---|---|
| 多 topic 同步和匹配 | 前端无法保证消息属于同一算法周期；录包可能缺 topic | 同一周期的计算结果、各输入时间戳、同步质量 |
| 领航车选择和轨迹偏差 | 需要车辆位置、ID 规则、坐标系和历史窗口；缺数据时容易用旧值 | lead vehicle id、匹配结果、current/max/mean deviation、validity |
| Planning 限速匹配 | 前端依赖 lane id 编码和 EM lane 版本 | 当前车道限速、限速来源、有效时间和匹配状态 |
| 障碍物决策距离重算 | 固定 THW/安全距离可能与规划器配置不一致 | planner 最终 target distance、决策类型、计算参数版本 |
| enum / bitmask 解释 | 前端和车端容易使用不同 proto 版本 | 结构化枚举名、错误码、原因和 schema/calculation version |
| pub delay / freshness | receiveTime、header timestamp、回放时间可能混用 | source timestamp、publish delay、stale/clock quality |
| CPU、心跳、模块健康 | topic 存在不等于进程健康；前端拿不到进程/磁盘/抑制原因 | 车辆健康状态、检查项、依赖项、故障原因和待接入状态 |
| 红绿灯和收费杆关联 | 需要 lane、定位、识别对象、置信度和时效性 | 带空间位置、lane id、状态、置信度、有效期的对象数组 |
| 颜色和风险判定 | `risk_level > 0`、CPU 阈值等是业务规则，不是 UI 规则 | severity/status；前端只把 severity 映射为颜色/icon |

## 四、建议的后端 Topic

### 方案 A：最小可行方案，两个稳定 topic

#### 1. `/vehicle/debug_overlay`

服务于 chassis、planning、control、safety 四类调试信息。一个 topic 的消息可以按 group 分组：

```text
DebugOverlay
  header
  schema_version
  calculation_version
  computed_at
  overall_quality: COMPLETE / DEGRADED / INVALID
  missing_inputs[]
  groups[]
    id: localization | planning | control | safety | lead_vehicle
    title
    values[]
      key
      label
      raw_value（保留类型）
      display_value（可选）
      unit
      enum_name（可选）
      severity: NORMAL / WARNING / FAULT / UNAVAILABLE / STALE / INVALID
      valid
      invalid_reason
      source_topics[]
      source_timestamps[]
      icon_key（可选语义，不是图片）
```

关键规则：

- 没有输入时必须是 `UNAVAILABLE` 或 `INVALID`，不能填 `0` 后让前端猜；
- 后端应保留每个值的来源 topic 和时间戳，方便回放核对；
- `display_value` 只为兼容人类阅读，前端仍应拿到 typed raw value；
- `severity` 是后端业务判定，前端只负责颜色、icon 和布局；
- `calculation_version` 用于解释同一字段在不同车辆软件版本中的差异；
- `missing_inputs` 说明是“没录到”“没收到”“schema 不匹配”还是“算法没有输出”。

#### 2. `/vehicle/diagnostic_summary`

服务于 StatusPanel。也可以直接复用标准 `/diagnostics` 的 `DiagnosticArray`，但车辆特有内容需要补充统一字段：

```text
VehicleDiagnosticSummary
  header
  schema_version
  overall_status
  checks[]
    id
    section
    label
    status: NORMAL / WARNING / FAULT / PENDING / STALE / UNKNOWN
    value
    unit
    reason
    source_topics[]
    source_timestamps[]
    dependencies[]
    valid
    stale_after_ms
    calculation_version
```

这样前端只需要订阅一个诊断 topic，按人群过滤 section/check，显示值、原因、来源和状态；不再根据 topic 是否存在制造“正常/待接入”。

### 方案 B：红绿灯和收费杆的结构化对象 topic

建议额外由后端发布 `/vehicle/traffic_control_state`，因为这些对象不仅显示文本，还要被 3D 使用：

```text
TrafficControlState
  header
  traffic_lights[]: id, position, lane_id, color, confidence, valid_until, source
  toll_gates[]: id, position, visible, raised, confidence, valid_until, source
```

如果已有感知后端可以直接输出这些字段，前端就不再读取 `/perception/em/lanes`、`/localization/output`、`/perception/nn/tlr`、`/perception/nn/tan` 做二次匹配。3D 只渲染对象，Overlay 可以读取同一对象的状态。

## 五、前端改造后的职责

### 前端保留

- 订阅 1 个 debug topic、1 个 diagnostic topic 和必要的 3D 对象 topic；
- 选择当前用户要看的 section/check；
- 用配置将 `severity`、`status`、`icon_key` 映射成颜色、icon 和布局；
- 将 typed value 按语言、单位和时区格式化；
- 展示数据来源、缺失原因、版本和时间；
- 对真正的单 topic 字段提供通用 Overlay 配置。

### 前端删除或降级为兼容层

- `legacyInfoOverlay.ts` 中的多 topic 聚合、历史轨迹统计、lead vehicle 选择、限速匹配和障碍物距离重算；
- StatusPanel 中依据 topic 存在性判定健康的逻辑；
- 前端硬编码 CPU 阈值、THW、安全距离和 Planning 错误码语义；
- 以前端 `receiveTime` 猜测跨 topic 的同帧关系；
- 缺字段时用 0、false 或上一次值继续显示为正常。

旧的 `/__lichtblick/overlay/*` 别名可以暂时保留，但应只作为兼容入口映射到后端正式 topic，并标注“legacy / derived”，不要继续扩大前端组合逻辑。

## 六、车端、云端、录制的落地方式

### 车端

车端最适合生成 `/vehicle/debug_overlay`、`/vehicle/diagnostic_summary` 和 `/vehicle/traffic_control_state`，因为它拥有进程状态、算法上下文、真实同步周期、配置版本和完整输入。生成的 topic 应与原始数据一起录制，保证离线回放时不依赖前端重新推导。

### 云端

云端负责保存 topic、schema、软件版本、车辆和任务信息，并允许按版本检索。对于旧录制中没有这些 topic 的文件，云端可以离线补算，但必须标注 `computed_by=cloud`、输入是否完整和计算版本，不能伪装成车端原始结果。

### 前端

前端只负责订阅、筛选、格式化、配置化 icon/颜色/布局和显示缺失原因。没有诊断 topic 时，应明确显示“诊断数据未提供”，而不是根据若干普通业务 topic 推断车辆正常。

## 七、迁移顺序

1. 先定义 `DebugOverlay` 和 `VehicleDiagnosticSummary` schema，确定 status、validity、source 和 version 字段。
2. 车端在不删除原始 topic 的情况下，同时发布新 topic 并录制。
3. 前端新增直接展示 Panel，和现有 legacy Overlay 并排比对。
4. 对照一段完整录包核验数值、时间戳、缺失输入和状态。
5. 新 topic 稳定后，legacy Overlay 只保留兼容读取，不再增加新的前端业务规则。
6. 最后删除前端历史统计、跨 topic 匹配和 StatusPanel 的推断逻辑。

## 八、判断标准

一个字段如果需要回答“车辆现在是否真的处于某状态”“算法为什么做了这个决策”“这个数值是否与另一 topic 属于同一周期”，就应由车端/后端直接提供。

一个字段如果只是回答“把已有 topic 的哪个字段放在哪里、用什么颜色和 icon 显示”，才适合留在前端配置化。

> 技术实现总览见 [README.md](./README.md)。
