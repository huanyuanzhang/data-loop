# Lichtblick 当前架构与数据流

## 一、整体分层

```text
┌─────────────────────────────────────────────────────────────┐
│ 车端 / 仿真端                                                │
│ 传感器、底盘、定位、感知、规划、控制、诊断、标定、录制        │
└───────────────┬───────────────────────┬─────────────────────┘
                │实时 bridge             │录制文件
                ▼                        ▼
┌──────────────────────┐      ┌──────────────────────────────┐
│ Foxglove WS/Rosbridge│      │ MCAP / EBAG / Bag / DB3 / ULog│
└──────────────┬───────┘      └──────────────┬───────────────┘
               └──────────────┬──────────────┘
                              ▼
┌─────────────────────────────────────────────────────────────┐
│ 数据源适配与 Player                                           │
│ DataSourceFactory → Player → Worker/缓存/时间线/播放状态     │
└──────────────────────────────┬──────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ 公共数据处理层                                                │
│ Topic alias → User Script → Message Pipeline → Converter     │
│ schema 解析、字段路径、时间、坐标、消息裁剪、状态处理          │
└──────────────────────────────┬──────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ Panel / Renderable                                             │
│ 3D · Image · Map · Plot · DynamicCharts · Diagnostic · Status  │
│ Raw · Table · State · Publish · CallService · Tab · AI         │
└──────────────────────────────┬──────────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ 布局、协作与云端                                               │
│ 本地 IndexedDB · 远程 Layout · 登录 · 配置 · 任务接口         │
└─────────────────────────────────────────────────────────────┘
```

## 二、输入到显示的详细链路

### 1. 数据进入

- 本地文件由 DataSourceFactory 创建 IterablePlayer。
- 远程录制文件通过 URL 读取，再进入同一 IterablePlayer。
- bridge 通过 WebSocket Player 持续发布 PlayerState。
- 每个消息包含 topic、schema、时间、接收时间和消息内容。

### 2. Schema 解析

- MCAP/EBAG protobuf 通过 FileDescriptorSet 和 protobuf Root 解码。
- ROS2 DB3 通过标准定义解码；`custom-ros2-msgs.json` 的自定义定义加载已废弃，仅保留历史容错。
- schema 名称用于匹配 Converter 和 Panel 支持列表。
- 缺失类型尽量降级为 warning，避免整个数据源无法打开。

### 3. 公共处理

```text
原始 topic
  → schema / message path
  → topic alias（例如 sensorparam → camera_info）
  → User Script（用户定义的虚拟 topic）
  → Message Pipeline（按订阅、时间和帧组织）
  → Message Converter（原始 schema → 标准显示 schema）
```

### 4. Panel 消费

| Panel 类型 | 数据来源 | 主要工作 |
|---|---|---|
| 3D | MarkerArray、PointCloud、LaserScan、Image、CameraInfo、TF、Pose、专用感知消息 | 坐标变换、场景渲染、图层/namespace、标签、过期和交互 |
| Image / DirectH265Video | Image、CompressedVideo、CameraInfo、Annotation | 解码、相机选择、图片配准和标注 |
| Map / BMap | LocationFix、Pose | 地图投影、轨迹和坐标转换 |
| Plot / DynamicCharts | message path、chart 数组、Planning/Control converter | 数值时间序列、曲线、polygon 和时间轴 |
| Diagnostic / StatusPanel | 标准诊断和车辆状态 topic | 等级、过期、CPU、错误、模块和版本汇总 |
| Raw / Table / State | 原始 topic 和字段 | 展开、字段浏览、表格和枚举状态变化 |
| Publish / CallService / Teleop | bridge 的实时能力 | 下发消息、服务和遥操作 |
| Tab / Layout | Panel 配置和布局树 | 分组、切换、保存、共享和迁移 |
| UserScript / AI Control | 数据源、topic/schema、Panel 状态 | 自定义派生、自动创建和配置 Panel |

## 补充、Overlay、调试信息和诊断的责任边界

当前项目中有两种不同的 Overlay：

1. **通用字段 Overlay**：从一个 topic 的一个 message path 读取字段，配置 raw/enum、颜色、icon、行列和位置。这是展示配置，可以继续由前端负责。
2. **Legacy 调试 Overlay**：`/debug_tool/*_overlay` 和 `/__lichtblick/overlay/*` 看起来是 topic，实际由前端组合定位、底盘、规划、控制、感知、PSM、内外参和交通信息。这部分包含跨 topic 同步、枚举解释、阈值、历史统计和状态判断，不应继续作为前端业务逻辑。

当前前端组合的具体输入和问题见 [Overlay 与调试信息边界](./overlay-diagnostics-boundary.md)，HTML 交付入口见 [Overlay 与调试信息边界 HTML](./overlay-diagnostics-boundary.html)。

建议车端/后端直接发布：

- `/vehicle/debug_overlay`：一个结构化 topic，按 localization、planning、control、safety、lead_vehicle 分组，带 typed value、severity、valid、reason、source timestamp、missing inputs 和 calculation version。
- `/vehicle/diagnostic_summary`：一个结构化诊断 topic，给 StatusPanel 直接使用；也可以基于标准 `/diagnostics` 扩展车辆专有字段。
- `/vehicle/traffic_control_state`：给 3D 使用的红绿灯/收费杆对象，带 position、lane id、状态、置信度和 valid_until。

这样前端只负责订阅、筛选、格式化、icon/颜色映射和布局。没有数据时必须显示“无法判定/数据未提供”，不能根据 topic 存在性显示正常，也不能用 0、false 或上一次值伪装当前状态。车端生成的派生 topic 应和原始数据一起录制；云端离线补算时要标明 `computed_by` 和 `calculation_version`。

## 三、数据处理归属

| 处理内容 | 车端/仿真端 | 云端 | 前端 |
|---|---|---|---|
| 定位、感知、规划、控制事实 | 主责 | 保存/检索 | 展示适配 |
| 标定真值和坐标关系 | 主责 | 版本管理 | 消费、校验、渲染 |
| 高吞吐录制 | 产生/落盘 | 资产管理 | 打开、回放 |
| 跨车辆索引、任务、权限 | 提供车辆标识 | 主责 | 发起和展示 |
| 字段读取、颜色、icon、布局 | 提供字段语义 | 配置版本 | 主责 |
| 红绿灯/收费站业务状态 | 提供权威口径、位置、置信度和有效期 | 保存结果和版本 | 目标是只渲染结构化对象 |
| Overlay / PNC 调试结果 | 同周期计算、缺失依赖、状态和版本 | 保存、检索和离线补算 | 只展示和个性化 |
| 车辆健康诊断 | 进程、硬件、算法和功能健康判定 | 保存诊断历史和任务关联 | 只显示后端 summary |
| 临时视图和个人脚本 | 提供输入 | 可选共享 | 主责 |

## 四、当前最关键的数据路径

### 感知 → 3D

```text
EmObstacles / NN Objects / OCC / Prediction / SensorFrame
  → obstacleConverters
  → MarkerArray
  → Markers / TopicMarkers
  → 3D box、label、速度箭头、轨迹、颜色层
```

### 车道/规划 → 3D 和 Plot

```text
EmLanes / LaneLines / Planning / ReferenceLines / Routing
  ├→ laneAndPathConverters / pncConverters
  ├→ MarkerArray → 3D 线、停止线、路径、终点
  └→ PlanningDebugPlots / ControlDebugPlots → Plot
```

### 相机 → Image/3D Image

```text
Image / H265
  + sensorparam 内参 → CameraInfo
  + sensorparam 外参 / TF → FrameTransforms
  + Annotation
  → Image / DirectH265Video / 3D Image
```

### 红绿灯 → 3D 状态

```text
EmLanes（位置） + Localization（当前车道） + TLR（颜色）
  → lane match
  → traffic_light_anchors / traffic_light_state
  → 3D 红绿灯和文字
```

当前这条链路仍有前端 lane match。目标链路是：

```text
车端/后端：EmLanes + Localization + TLR
  → 同周期匹配、置信度和有效期
  → /vehicle/traffic_control_state
  → 前端 3D 和 Overlay 只渲染
```

### 收费站 → 3D 状态

```text
EmLanes（收费杆锚点） + TAN（visible/raised）
  → toll_gate_anchors / toll_gate_state
  → 3D 隐藏、红色关闭杆、绿色开启杆
```

收费站同样应由车端/后端直接给出对象位置和状态，前端不再用 EM lanes 与 TAN 二次推导业务状态。

## 五、布局和云端架构

- `PanelCatalog` 注册内置 Panel 和扩展 Panel。
- `CurrentLayoutProvider` 管理当前工作区布局、Panel 配置和迁移。
- `LayoutManager` 管理本地布局、远程布局、共享、同步、冲突和删除。
- `DeepWayAuthProvider` 提供登录用户，`RemoteLayoutStorageGate` 决定是否启用远程布局。
- `autodrive-layouts.json` 提供默认工作区；版本号变化触发升级迁移。
- AI Control/CLI 可以枚举数据源、topic/schema、Panel、settings tree 和布局，并执行创建/修改工作流。

## 六、架构当前边界

### 已经具备

- 多种历史文件和实时数据源统一进入 Player。
- 自定义 schema 和 proto 可以解析。
- 专用车端数据可以通过 Converter 进入标准 Panel。
- 3D、地图、图像、曲线、诊断和状态 Panel 已形成体系。
- 布局、登录、远程共享和部分自动化能力已具备。

### 仍需治理

- schema 版本、字段版本和 CDR 兼容策略需要更明确。
- 车端派生状态和前端展示派生状态需要区分并加来源标记。
- Overlay、StatusPanel 和 3D 交通对象目前仍有前端组合逻辑，缺数据时可能只能给出“无法判定”；应迁移到带版本的后端 topic。
- 前端不能可靠获取进程、磁盘、抑制码、MRC、同周期输入和完整算法上下文，因此不能把 topic 存在性当作车辆健康。
- 跨 Panel 的派生数据缓存还不统一。
- 云端任务、标注、历史检索和审计还没有形成完整闭环。
- icon、阈值、字段映射和 Overlay 还没有统一配置中心。
- 3D 与 Raw Messages 的大数据量性能需要继续优化。
