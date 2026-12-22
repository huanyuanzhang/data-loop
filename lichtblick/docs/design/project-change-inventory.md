# Lichtblick 项目改动全量台账

更新时间：2026-07-22

本文回答：**当前整个项目已经改了什么，每个修改解决了什么问题，影响了哪些数据和 Panel，目前还剩什么问题。**

## 一、项目整体改动地图

| 改动域 | 已经解决的问题 | 主要影响 |
|---|---|---|
| 数据源和回放 | MCAP、EBAG、Bag、DB3、实时 bridge 等数据无法统一接入或大文件无法稳定回放 | 车端录制、云端文件、仿真数据、所有 Panel |
| schema / proto | 自定义消息不能解析、schema 不兼容、用户看不到消息类型 | DB3、MCAP/EBAG、Message Path、Converter |
| 3D 感知 | 自定义感知消息不能直接在 3D 中显示，颜色、标签、轨迹和来源不统一 | 3D Panel、障碍物、车道、预测、雷达 |
| PNC 和交通要素 | 规划、控制、红绿灯、收费杆没有统一的可视化表达 | 3D、Plot、Overlay、车辆状态 |
| 自定义 Panel | 通用 Panel 无法覆盖百度地图、动态图表、车辆状态、H265、播放性能等专用场景 | BMap、DynamicCharts、StatusPanel、DirectH265Video 等 |
| 布局和协作 | 默认布局不可演进、共享布局冲突、用户无法按角色复用视图 | Web/Desktop、远程布局、Tab、Panel 配置 |
| 性能和稳定性 | 大文件内存峰值、3D 断流残影、Raw Messages 卡顿、渲染高频消耗 | IterablePlayer、3D、Raw Messages、threepro |
| 操作和自动化 | 只能人工打开文件和面板，缺少 URL 播放控制、topic 直达和 AI/脚本入口 | Workspace、Topic List、AI Control、User Script |

## 一点五、Feature 覆盖索引

下表按 `docs/INDEX.md` 当前登记的 feature 汇总，避免把“有实现”和“已完全验收”混为一谈。

| Feature | 当前改动/能力 | 状态 |
|---|---|---|
| ebag-local | EBAG 本地/远程读取、Worker、Range、lazy index、时间范围和回放 | done |
| custom-db3-msgs | ROS2 自定义 `.msg` 生成 JSON，DB3 自定义 topic 解码 | done |
| baidumap-panel | BMap SDK 代理、LocationFix、坐标转换和轨迹 | done |
| layout / login | 本地/远程布局、登录、权限、同步和冲突处理 | done |
| proto-update | FDS 生成、protobuf 依赖打包和历史 schema 兼容 | done |
| radar-lidar | 雷达业务对象转 PointCloud2，恒等外参和坐标修正 | done |
| i18n-zh-CN | 中文命名空间、Panel、设置树和错误提示 | done |
| schema-type-display | Topics/Settings 展示 schema type 和开关 | done |
| h265 | H265 Annex B、WebCodecs、Electron 原生解码和回退 | done |
| data-socket | Foxglove WebSocket、协议能力、Worker 解码 | done |
| perception-3d-visualization | 障碍物、车道、预测、雷达、激光雷达和 OCC 3D | done |
| three-dee-info-overlay | 3D DOM overlay、多 topic、字段路径和枚举显示 | done |
| autodrive-layouts | 默认工作区、版本升级和布局迁移 | done |
| dynamic-charts | 从 `*.charts` 动态生成曲线和 polygon | draft |
| nn-monitor-layout | NN Monitor 默认布局、频率和诊断视图 | draft |
| threepro | SmoothPolyline 渐变、虚线、抗锯齿和类型兼容 | done |
| playback-performance | 播放、消息、渲染、内存和 3D stats | done |
| url-playback | URL 打开、自动播放、暂停、Seek 和 workspace 控制 | done |
| grid | 3D 网格和显示配置 | done |
| three-dee-topic-staleness | 3D topic 过期隐藏和静态 topic 例外 | done |
| traffic-light-state | 车道、定位、TLR 跨 topic 红绿灯状态 | done |
| toll-gate-state | 车道、TAN 跨 topic 收费杆状态 | done |
| lead-vehicle-layer | 前车/LeadVehicles 数据入口仍有历史并存问题 | known-issue |
| visualconfig | icon、阈值、Overlay、车辆/感知/规划显示规范 | draft |
| pnc | 安全、控制、规划、参考线、轨迹和 routing 可视化 | draft |
| ai-control | 外部读取数据、创建 Panel、修改布局和配置 | draft |
| raw-messages-perf | 旧 Raw Messages 大数据量性能治理 | known-issue |
| topic-list-raw-message | Topic List、Raw Messages 侧栏和直达查看 | done |
| optimization-roadmap | Player、脚本、3D、Raw Messages、Worker 和构建优化路线 | draft |
| track-history | 轨迹跨时间窗口显示和性能治理 | draft |

## 二、数据源、车端和云端接入改动

### 1. EBAG 数据源

**原问题**：Lichtblick 不能打开 Apollo EBAG；大文件整体加载会造成内存峰值；远程文件如果全量下载，打开速度慢。

**已经做的修改**：

- 新增 EBAG 本地数据源和文件选择/拖拽入口。
- 在 Worker 中解析 EBAG 二进制格式、版本行、文件头、Connection、Chunk、Index 和 `msg_def`。
- 本地使用 Blob 按需读取，避免 `new ArrayBuffer(file.size)`。
- 远程 EBAG 使用 HTTP Range、缓存文件抽象和 lazy index。
- 进入 `EbagIterableSource → WorkerSerializedIterableSource → IterablePlayer → MessagePipeline → Panel`。
- 支持 topic 列表、schema、消息数量、播放、Seek、反向查找和 3D 显示。

**解决的问题**：

- 文件选择器不能关闭：兼容 `args.file` 和 `args.files[0]`。
- Worker 中 File 句柄丢失：改用 BlobReader/Filelike。
- 大文件 OOM：改为按需读取和 chunk 缓存。
- `BigInt(undefined)`：增加时间字段归一化。
- endTime 不准确：用 Index Records 计算时间范围。
- 远程打开请求过多：远程采用 lazy index 和缓存。

**状态**：已完成。影响所有可消费 EBAG topic 的 Panel。

### 2. MCAP、Bag、DB3 和远程文件

- MCAP 支持本地文件、多文件、索引/非索引读取、Worker 解压和回放。
- 远程文件支持 `.bag`、`.mcap`、`.ebag`、`.db3` URL 入口。
- ROS 1 Bag、ROS 2 DB3 复用 IterablePlayer。
- 远程 DB3 当前仍是全量下载，因为 SQLite/sql.js 尚不支持 Range 随机读取。
- DB3 的自定义消息定义通过静态 JSON 加载，远程 DB3 的自定义 topic 可以被解析。

### 3. 实时 bridge / data socket

**原问题**：浏览器直接接高频车端数据时，主线程容易被 WebSocket 消息和解码阻塞；缺少统一协议支持。

**已经做的修改**：

- 增加 Foxglove WebSocket Server/Client/协议解析。
- JSON 控制面负责握手、订阅、发布、服务和参数能力。
- 二进制数据面负责高流量传感器、点云和消息数据。
- Web Worker 承担 socket 和解码，主线程负责 Panel 状态和渲染。
- 支持 JSON、Protobuf、ROS1、CDR 等序列化形式。
- 服务端可声明 `clientPublish`、`services`、`parameters`、`assets` 等能力。

**解决的问题**：实时车端、仿真端和外部数据服务可以通过同一套 Player/Panel 机制接入，且不直接阻塞界面。

**状态**：已完成。影响实时车端、仿真端、Publish、CallService、Parameters、Teleop 和所有实时 Panel。

## 三、schema、proto 和消息兼容改动

### 1. Proto/FDS 管理

**原问题**：消息定义分散，运行时无法稳定构造 protobuf 类型；外部依赖缺失时无法编译；schema 名称历史不一致。

**已经做的修改**：

- 管理 `proto/` 中约 281 个自定义 proto 和 12 个外部 stub。
- 通过 `scripts/generate-fds.sh` 生成自包含 `proto-decoded/file_descriptor_set.bin`。
- 使用 `--include_imports` 将依赖一起放入 FDS。
- 运行时通过 protobufjs Root 解析 FDS，再按 schema 名称解码。
- 在 JS 层处理 `tf_msgs` / `tf2_msgs` 等历史别名，不直接破坏 FDS。

**解决的问题**：MCAP/EBAG 中的 protobuf 消息可以根据 schema 动态解码，并供 Converter 和 Panel 使用。

### 2. ROS2 DB3 自定义消息（已废弃）

**原问题**：DB3 文件本身不带消息定义，原实现只支持标准 ROS2 类型；`chassis_msgs`、`perception_em_msgs` 等自定义 topic 会被跳过。

**历史实现**：

- 曾将 `proto/msg/` 下约 270 个 `.msg` 预编译成 `public/custom-ros2-msgs.json`，并在页面启动时合并标准 ROS2 定义。
- 该自定义消息路径现已废弃，仅保留历史文件的非阻塞容错；后续 proto、消息语义和可视化无需维护其 JSON 或生成脚本。
- 标准 ROS2 DB3 继续使用标准定义；无法解析的自定义 topic 仍按 warning/跳过方式降级。

**历史验证结果**：约 22435 条消息、40+ topics 的 DB3 曾可解析绝大部分自定义 topic，并进入 3D、Gauge、Plot、State Transitions；该结果不再构成支持承诺。

**当前边界**：不修复 `/pnc/control` 等自定义 DB3 消息定义版本差异；完整移除该能力需另建变更。

### 3. Schema 在 Settings 中展示

**原问题**：用户在 Topics 列表中只能看到 topic 名称，不知道它是 `PointCloud2`、`MarkerArray` 还是业务自定义类型。

**已经做的修改**：

- `SettingsTreeNode` 增加 schema type 字段。
- 在 topic settings 节点中展示 `topic.schemaName`。
- 增加 `SHOW_SCHEMA_TYPE_NAME` 开关。
- 只有展开并开启开关时显示，降低默认信息密度。

**解决的问题**：用户可以直接判断 topic 能否被 3D、Plot、Map 或 Raw Messages 消费，也能定位 schema 不匹配导致的“没有画面”。

### 4. 消息转换体系

当前已注册的主要转换：

| 原始 schema | 目标 schema | 解决的问题 |
|---|---|---|
| TFMessage | FrameTransforms | 专用 TF 消息无法进入通用坐标树 |
| TransForms | FrameTransforms | sensorparam 外参无法直接供 3D 使用 |
| TransForms | CameraInfo | 内参无法供 Image/3D Image 配准 |
| RadarObsArray | PointCloud2 | 雷达专用对象无法按通用点云显示 |
| 感知障碍物多种 schema | MarkerArray | 自定义障碍物无法进入 3D marker 渲染链 |
| 车道/轨迹/规划/路由 | MarkerArray | 车道和规划专用消息无法统一画线和标签 |
| 定位/GPS | LocationFix / PoseInFrame | 定位消息无法直接进入地图/3D |
| Planning / Control | 自定义 Plot schema | PNC 调试量无法直接进入曲线 Panel |

Converter 通常保留原始事件，并在 Panel 请求目标 schema 时按需产生展示消息；原始数据仍可在 Raw Messages 中查看。

## 四、3D、感知和交通要素改动

### 1. 感知 3D 可视化

**原问题**：感知消息是业务自定义结构，3D Panel 只能直接消费标准 Marker/PointCloud 等格式；不同 topic 的颜色、标签和透明度不一致。

**已经做的修改**：

- 障碍物转换为 box、edge、label、velocity、accel、focus、trajectory 等 namespace。
- 支持 EM、NN、OCC、预测障碍物、前车、V2V、雷达、激光雷达、挂车检测。
- 按对象类型、来源、速度、风险和 topic 前缀设置颜色和标签。
- 统一 Dreamview 风格的 ID、距离、速度、类型信息。
- 对 `SensorFrameMessage` 按 lidar/radar/generic 缓存并合并，避免同 topic 交替覆盖。
- NN OCC 使用共享 BoxGeometry 和实例化 mesh，降低体素渲染成本。

**解决的问题**：不同感知算法输出可以在同一 3D 场景中对比，且原始业务消息无需先在车端改成 MarkerArray。

### 2. 红绿灯

**原问题**：单独的车道、定位和信号识别消息都无法直接回答“当前车辆对应哪盏灯、灯是什么颜色”。

**已经做的修改**：

- `/perception/em/lanes` 中扫描 `roadmark_type=5` 生成空间锚点。
- `/localization/output` 提供当前 HD lane id。
- `/perception/nn/tlr` 提供颜色和识别对象。
- 按车道关联匹配当前车辆对应的灯。
- 生成 synthetic topic：`traffic_light_anchors`、`traffic_light_state`。
- 支持 3D 球体和 `RED/GREEN/YELLOW` 文字层。
- 过期状态不继续显示为最新状态。

**已知边界**：lane id 仍依赖上游字符串编码；多灯同时命中时的优先级和置信度还需要车端口径。

### 3. 收费站 / 抬杆

**原问题**：收费杆状态和 stop line 几何不是同一类数据，不能只靠一个 map topic 完成显示。

**已经做的修改**：

- 从车道数据的 `roadmark_type=301` 生成收费杆空间锚点。
- 从 `/perception/nn/tan` 读取 `barrier_arm_visible` 和 `barrier_arm_raised`。
- 生成 `toll_gate_anchors`、`toll_gate_state`。
- hidden / red closed / green open 三种显示状态。

### 4. 3D 信息覆盖层

**原问题**：历史 debug_tool overlay 依赖后端组合消息，Web 端无法复用；前端字段和 3D converter 消息还可能互相覆盖。

**已经做的修改**：

- 在 3D Canvas 上增加独立 DOM overlay。
- 支持多个 topic、字段路径、原始值/枚举语义、颜色规则、行列布局和显示位置。
- legacy overlay 路径在前端展开为原始 topic，并按当前消息重新组合。
- 默认使用前端 alias，避免把本地合成数据伪装成真实后端 topic。
- overlay 只读 raw message，3D converter 继续消费 MarkerArray，避免 schema 同名时被覆盖。
- 缺 topic 显示缺失提示，无当前消息显示 `—`。

## 四点五、Overlay 和调试信息的前端组合边界

当前 Legacy Overlay 并不是一个真实的后端 topic，而是前端把多个 topic 组合成文本。具体包括：

| 前端结果 | 当前输入 | 前端正在做的事情 | 建议后端输出 |
|---|---|---|---|
| Chassis Overlay | localization、chassis、vehicle body、PSM、lead vehicle、V2V、sensorparam、EM lanes、TLR、TAN、prediction | 定位/车辆/前车/偏差统计/内外参延迟/红绿灯/收费杆拼接 | `/vehicle/debug_overlay` 的 localization、lead_vehicle、traffic group |
| Planning Overlay | planning、localization、EM lanes | 限速匹配、障碍物目标距离重算、platoon/场景/阶段/错误码解释 | 后端直接给最终限速、目标距离、决策结果、状态和版本 |
| Control Overlay | control、localization、chassis_info、vehicle_body | yaw/pitch 推导、目标/实际值拼接、车重和 MPC 字段组合 | 同一控制周期的 typed debug 结果 |
| Safety Overlay | safety_control、safety_monitor | 读取风险字段，并按 `risk_level > 0` 选颜色 | 后端给 severity、trigger reason、validity；前端只映射颜色 |
| StatusPanel | 诊断、心跳、底盘、定位、感知、PNC、CPU、软件错误等约 16 个 topic | topic 存在性、最近两条消息间隔、CPU 90/98 阈值、pending 占位 | `/vehicle/diagnostic_summary` 或标准 `/diagnostics` 扩展 |

### 为什么当前诊断容易误判

- topic 存在只能说明数据流出现过，不能说明进程、硬件或功能健康；
- 字段缺失时 `0`、`false` 和上一次有效值有可能被显示成当前值；
- 前端混合 receive time、header timestamp、回放 current time，无法保证跨 topic 同周期；
- 领航车选择、历史轨迹偏差、规划限速、障碍物距离和 error bitmask 解释都依赖车端上下文；
- CPU 阈值、THW、安全距离和风险颜色在前端硬编码，可能和车端软件版本不一致。

因此建议：Overlay 页使用一个 `/vehicle/debug_overlay`，StatusPanel 使用一个 `/vehicle/diagnostic_summary`，红绿灯/收费杆 3D 使用一个带空间对象和有效期的 `/vehicle/traffic_control_state`。前端保留字段展示、个性化筛选、格式化、icon/颜色和布局，不再负责业务判定。

详细的输入清单、建议 schema 和迁移步骤见 [Overlay 与调试信息边界](./overlay-diagnostics-boundary.md)；交付给非开发人员时使用 [HTML 页面](./overlay-diagnostics-boundary.html)。

## 五、自定义 Panel 和界面能力

### 1. StatusPanel：车辆状态中心

**原问题**：通用 Raw Messages 或单个 Diagnostic Panel 无法向车辆使用者提供“车辆是否健康”的总览；多个状态 topic 的组合逻辑暴露给用户，且缺失数据容易被误判为正常。

**已经做的修改**：

- 新增 `StatusPanel` 自定义 Panel。
- 按“车辆与传感器、系统节点、资源与数据、编队与功能、版本与车辆参数”分组。
- 顶部汇总故障、预警、正常、待接入数量。
- 用最新消息、相邻接收时间和 topic 存在性判断状态。
- OBU/PBOX 读取诊断布尔字段。
- CPU 按阈值显示正常、预警、系统过载。
- EBS 车重和 PNC control 车重并列展示。
- 软件错误统计、模块输入检查、版本和车辆参数展示。
- 主视图保持紧凑，详情弹窗展示 Topic、当前值、原因、时间和原始上下文。
- 占位项明确显示“待接入”，不再用空 RawMessages 代替状态。

**仍需车端/云端补充**：9V5R3L、EHPS、硬盘落盘、模块进程、完整抑制码、MRC 原因和统一健康状态协议。

### 2. BMapPanel：百度地图

**原问题**：国内使用场景需要百度地图，通用 Map 不满足 SDK、坐标转换和国内地图服务要求。

**已经做的修改**：

- 新增 `BMap` Panel。
- 通过代理加载百度地图 SDK，避免每个环境重新处理 AK/域名白名单。
- 消费统一的 `foxglove.LocationFix`，避免地图面板理解各类车端定位 schema。
- 支持位置轨迹、坐标转换、地图初始化和配置。

### 3. DynamicCharts：动态曲线

**原问题**：PNC chart 数组会动态描述多张图、多个 line 和 polygon，固定 Plot 无法覆盖新图表。

**已经做的修改**：

- 新增 `DynamicCharts` Panel。
- 配置核心是 `topicPath`，可指向任意 `*.charts` 数组。
- 根据消息中的 title、lines、polygons、options 自动生成图表。
- 支持 polygon 区域、普通单列和全屏多列布局。

**状态**：Feature 仍标记 draft，需要继续验证不同 chart 数据和默认布局。

### 4. H.265 直播放 Panel

**原问题**：浏览器 WebCodecs 和 Chromium Linux 环境无法稳定解码车端 H.265。

**已经做的修改**：

- 自实现 HEVC Annex B / SPS 解析，识别关键帧和分辨率。
- 普通环境复用 WebCodecs。
- Linux Electron 通过 preload 调用 ffmpeg/VAAPI，软件解码作为回退。
- 统一使用 `DirectH265Video` 提供 H.265 裸流或 JPEG 帧直播放，绕过 Three.js 纹理上传。
- 过时的 Electron-only `NativeH265Image` 已下架，不再出现在面板目录中。

### 5. PlaybackPerformance：播放性能 Panel

**原问题**：大文件播放时用户不知道瓶颈在读取、解码、消息处理还是 WebGL 渲染。

**已经做的修改**：

- 新增播放性能 Panel 和 3D Stats overlay。
- 显示播放、消息、渲染、内存等指标。
- 与 IterablePlayer、MessagePipeline、3D renderables 和 schema 解析性能治理联动。

### 6. 其他自定义/扩展 Panel

| Panel/能力 | 解决的问题 |
|---|---|
| `RawMessagesVirtual` | 大消息树展开卡顿，使用虚拟列表降低 DOM 压力 |
| `SensorFrequency` | 只看 topic 不知道传感器是否持续、频率是否异常 |
| `TopicGraph` | 无法观察 topic/schema/连接关系 |
| `BMap` | 国内地图服务和坐标转换 |
| `DynamicCharts` | 动态 chart 数组 |
| `StatusPanel` | 车辆健康状态聚合 |
| `DirectH265Video` | H.265/JPEG 直播放 |
| `Tab` | Panel 分组、切换和嵌套布局 |
| `UserScriptEditor` | 用户在前端生成虚拟 topic 和自定义可视化 |
| `AI Control` | 通过 API/CLI 读取数据源、创建 Panel、修改布局和 Panel 配置 |

## 六、布局、登录和协作改动

### 默认布局

- 维护 Drive、Perception、PNC、NN Monitor、状态和图像等工作区视图。
- 布局版本化并通过 `MAX_SUPPORTED_LAYOUT_VERSION` 提示升级。
- 默认新增感知层、红绿灯、收费杆、规划/控制图表和相机入口。
- 兼容旧 3D Panel 配置并迁移到新的 3D 结构。
- 用户拒绝升级不覆盖自定义布局。

### Layout 存储

- 本地 IndexedDB 保存布局和最近状态。
- 远程布局支持读取、保存、更新、删除、共享和冲突处理。
- DeepWay 登录后注入远程布局存储。
- LayoutManager 负责本地/远端同步，不让 Panel 自己管理持久化。

### 登录和中文化

- DeepWay 认证、用户信息、HTTP 拦截和远程布局权限接入。
- zh-CN 覆盖 23 个 i18n 命名空间，与英文结构保持一致。
- 主题、Panel、设置树和错误提示可以按语言切换。

## 七、性能和稳定性改动

| 改动 | 解决的问题 | 当前状态 |
|---|---|---|
| Worker 读取/解码 | 大文件和高频消息阻塞 UI | 已完成基础能力 |
| IterablePlayer 缓存/采样/内存估算 | 回放内存峰值和消息重复处理 | 已完成部分治理 |
| 3D topic staleness | 断流后保留旧图形造成误判 | 已完成，静态配置 topic 例外 |
| SmoothPolyline / threepro | 多段线渐变、虚线、抗锯齿和 NaN 问题 | 已完成基础组件 |
| Three.js geometry/cache | 模型、mesh、triangle 重复创建和上传 | 已完成部分优化 |
| RawMessagesVirtual | 大消息树渲染卡顿 | 虚拟化版本已存在，旧 Panel 仍有性能问题 |
| PlaybackPerformance | 缺少性能可观测性 | 已完成 Panel，继续扩展指标 |
| URL playback | URL 打开后无法自动播放、暂停、Seek 或控制 workspace | 已完成 |

## 八、当前已知问题和未完成项

### Feature 已标记 known-issue

- `lead-vehicle-layer`：历史 `LeadVehicles` 与当前 `EmObstacles`/前车数据并存，默认布局和数据入口仍需统一。
- `raw-messages-perf`：旧 RawMessages 在大数据量下仍可能卡顿，虚拟化迁移尚未完全替代旧实现。

### Feature 仍为 draft

- DynamicCharts 的通用 chart 数据覆盖和默认布局。
- NN Monitor 默认布局和诊断语义。
- visualconfig 的配置化 icon、阈值、Overlay 和 3D 规范。
- PNC 全量规划/控制/安全数据验收。
- AI Control 端到端工作流和权限边界。
- Track History 的跨时间窗口和性能治理。
- Optimization Roadmap 中的长期构建、Worker、3D 和 Raw Messages 优化。

### 仍需要车端/云端提供

- 统一车辆健康状态 schema。
- 录制任务、停止任务、仿真任务和审计。
- 跨车辆、跨任务历史索引。
- 兴趣时间段和标注的保存、审核、版本管理。
- 统一红绿灯/收费站状态契约和置信度。
- 完整、带版本的内外参和标定质量状态。

## 九、当前工作区未提交改动

截至 2026-07-22，`git status` 中看到的修改如下。这些是当前工作区改动，不等同于全部历史功能：

| 修改 | 具体内容 | 解决的问题 |
|---|---|---|
| `formatTime.ts` / `EndTimestamp.tsx` | 新增带日期、毫秒和时区的 24 小时格式 `YYYY-MM-DD HH:mm:ss.SSS z` | AppBar bridge 结束时间缺少完整日期/时区，AM/PM 不符合需求 |
| `PlotCoordinator.ts` / `PlotCoordinator.test.ts` | 当曲线使用 `messageTimestamp` / `headerStamp` 时，记录最新消息时间作为 follow window 右端，并补充回归测试 | bridge 的消息时间可能晚于 `/clock` 或系统时间，CPU 曲线窗口无法按实际数据滚动 |
| `autodrive-layouts.json` | CPU Plot 增加 `followingViewWidth: 60` | 实时 bridge 下 CPU 曲线保持最近 60 秒窗口并自动滚动 |
| `CurrentLayoutProvider/constants.ts` | 默认布局版本 33 → 34 | 让用户收到新默认布局升级提示 |
| `autodrive-layouts/README.md`、`impl.md` | 记录 CPU 自动滚动、时间显示和布局版本变化 | 让默认布局行为和升级原因可追踪 |
| `SmoothPolyline.ts` | gradient texture 数据兼容 `Uint8Array | Uint8ClampedArray` | 兼容 Three.js texture 实际返回的 typed array 类型，避免不必要的强制类型转换 |
| `formatTime.test.ts` | 增加新时间格式测试 | 防止日期、时区和负时间输入回归 |

当前工作区还存在其他用户修改，不能在本台账中替用户推断其业务含义；以上只列当前 diff 中可以确认的项目改动。
