---
status: draft
owner: visualization-architecture
source_paths:
  - packages/suite-base/src/messageConverters/
  - packages/suite-base/src/panels/
  - packages/suite-base/src/players/
  - packages/suite-desktop/src/preload/
  - packages/den/video/h265/
  - scripts/install-chrome-h265.sh
  - scripts/build-chrome-h265-runtime.sh
  - packages/suite-web/public/autodrive-layouts.json
last_updated: 2026-07-22
---

# Lichtblick 实现与交付台账

> 总体数据流见 [index.html](./index.html)。本文件记录“已经采用了什么实现”，不把建议方案写成现状。

## 记录规则

每个实现项至少回答：输入是什么、在哪一层处理、具体算法或策略、输出到哪里、解决了什么问题、有哪些限制、如何部署。状态分为“已实现”“部分实现”“人工流程”“建议迁移”。

## 1. 数据入口

| 实现项 | 已做处理 | 输出 | 限制 |
| --- | --- | --- | --- |
| MCAP / Bag / DB3 | 文件/远程 URL 读取、schema 和时间解析、索引、Seek、按需读取 | Player 统一 Topic/Schema/MessageEvent | 不做业务诊断 |
| EBAG | Worker 解析、本地 Blob 按需读取、远程 Range、缓存、lazy index、时间范围恢复 | 适配 IterablePlayer | 自定义格式兼容依赖 msg_def 完整性 |
| Bridge | Foxglove WS、Rosbridge、Data Socket 实时接入和订阅裁剪 | PlayerState 和实时 MessageEvent | 可能乱序、缺失、网络抖动 |

## 2. VLD 车道曲线采样

- 输入 Topic：`/perception/nn/vld`
- 输入 schema：`perception_nn_msgs.msg.LaneLines`
- 处理位置：`laneAndPathConverters.ts` 的 `nnLaneLinesConverter`
- 输出 schema：`visualization_msgs.msg.MarkerArray`
- 最终显示：3D Panel 的 lane 和 label namespace

实现过程：

1. 通过 `event.topic.includes("vld")` 判断当前数据属于 VLD。
2. VLD 不优先使用 `line3d[].points[]`，固定读取 `line_curve`。
3. 读取 `curve[]` 多项式系数以及 `xmin/xmax`。
4. 在 `[xmin,xmax]` 上等距采样 24 个 x。
5. 对每个采样点计算 `y = Σ coefficient[degree] × x^degree`，z 固定为 0。
6. 生成 MarkerArray LINE_STRIP；颜色固定为橙色 `(1, 0.55, 0.1, 0.85)`，标签增加 `[VLD]`。
7. frame_id 为空、模型路径或 `.hbm` 时归一化为 `vehicle`。

限制：固定 24 点不是按曲率自适应；`line_curve` 缺失、范围非法时不显示；业务识别依赖 Topic 名包含 `vld`；若消息多项式定义改变，前端需要同步修改。

## 3. H265 Chrome / Electron 兼容策略

H265 当前不是单一路径，而是三条实现：

### 3.1 Web / 普通浏览器

- H264/H265 共用 WebCodecs VideoPlayer。
- 前端解析 HEVC Annex B 和 SPS，生成 Chrome 所需 codec 配置。
- Chrome 只有在浏览器构建、GPU 后端、驱动和硬件同时支持时才能解码；Linux X11 不承诺普遍可用。
- 无可用 decoder 时非关键帧静默降级，避免错误刷屏。
- 产品层面的稳定兜底仍是 H264 流或 Electron 原生解码，不能把 Linux Chrome H265 当成无条件能力。

### 3.2 受控 Linux Chrome 车辆环境

- `install-chrome-h265.sh` 检测 X11/Wayland，选择对应 Chrome 参数和独立 profile。
- 启动前遍历 Intel/AMD DRM render node，按管理员显式 runtime、系统 runtime、私有 fallback 的顺序验证 VAAPI 和 HEVC VLD profile；系统候选由 libva 按 PCI ID 自动选择驱动。
- X11 默认走 GL VAAPI；Vulkan 仅作为显式诊断选项，避免旧图形栈在开始解码后破坏 WebGL。
- 局域网 HTTP 页面通过专用 profile 配置受控 insecure-origin 例外；长期仍应使用 HTTPS。
- 私有 VAAPI runtime 按 Ubuntu 20.04/22.04/24.04 分包，校验系统版本、架构和 manifest，不覆盖 `/usr/lib`，不修改 `ldconfig`。
- 安装或检查失败时停止更新入口，记录日志并给出可复制诊断命令，不伪装成功。

### 3.3 Linux Electron

- 绕过 Chromium HEVC 管线，renderer 通过 preload 调用持久化 ffmpeg 解码会话。
- 后端按 `cuvid → vaapi → software` 探测，使用第一个可工作的路径。
- ffmpeg stdin 接收 HEVC Annex B，stdout 输出 JPEG image2pipe。
- Image Panel：JPEG → Blob → ImageBitmap → Three.js texture。
- DirectH265Video：H.265 裸流通过 MSE 播放，JPEG 帧通过 `<img>` 显示；不经过 Three.js 纹理路径。
- `.deb` 声明系统 `ffmpeg` 依赖；tar.gz 或手工部署必须自行提供 ffmpeg，或设置 `LICHTBLICK_FFMPEG_PATH`。

限制：Chrome VAAPI 依赖目标机实测；Electron 软件回退资源消耗高；连续 JPEG 通过 SOI/EOI 拆帧；没有专门处理 B-frame reorder；ffmpeg 异常退出时当前帧失败。

## 4. 单 Topic Converter

| 处理 | 输入 | 输出 | 用途 |
| --- | --- | --- | --- |
| TF / 标定 | TFMessage、sensorparam TransForms | FrameTransforms、CameraInfo | 3D 坐标树、图像投影 |
| 雷达 | DeepwayRadarObsArray | PointCloud2 | 3D 点云 |
| 障碍物 | NN、EM、OCC、Prediction、Radar、Trailer 等 | MarkerArray | box、标签、速度、轨迹 |
| 车道和路径 | EM Lanes、NN LaneLines/Trajectory、Planning、ViewLane | MarkerArray | 线、停线、轨迹、文本 |
| 定位 | LocalizeOutput、Global/Local result、SensorGps | LocationFix、PoseInFrame | Map、BMap、3D |
| PNC | ReferenceLines、Routing、Planning、Control | MarkerArray、PlanningDebugPlots、ControlDebugPlots | 3D 和曲线 |

这些转换属于展示适配；它们不应得出车辆健康、安全状态等权威业务结论。

## 5. 前端跨 Topic 整合

| 实现 | 输入 | 前端结果 | 当前问题 |
| --- | --- | --- | --- |
| Chassis Overlay | 最多 11 个定位、底盘、PSM、前车、车道、TLR/TAN 等 Topic | `/__lichtblick/overlay/chassis` | 前车选择、历史统计和跨周期拼接都在前端 |
| Planning Overlay | Planning + Localization + EM Lanes | `/__lichtblick/overlay/planning` | lane 匹配、固定 THW/安全距离、错误位解释 |
| Control Overlay | Control + Localization + Chassis | `/__lichtblick/overlay/control` | 输入可能不属于同一控制周期 |
| Safety Overlay | safety_control / safety_monitor | 前端 safety overlay | `risk_level > 0` 的颜色规则在前端 |
| 红绿灯 | Localization + EM Lanes + TLR | `traffic_light_anchors/state` | lane 与对象字符串匹配，时间同步脆弱 |
| 收费杆 | EM Lanes + TAN | `toll_gate_anchors/state` | 几何和状态来自不同 Topic |

以上结果目前是前端展示产物，不是车端录包中的权威 Topic。目标是由车端提供结构化 DebugOverlay、DiagnosticSummary 和 TrafficControlState，前端只做显示。

## 6. 自定义 Panel

| Panel | 已做处理 | 定位 |
| --- | --- | --- |
| StatusPanel | 读取 16 个 Topic，计算存在性、间隔、错误数和 CPU 90/98 阈值；部分项目仍为待接入 | 当前可用，但权威健康结论应迁到车端 |
| DynamicCharts | 从 Planning 的 charts 数组动态创建图表 | 单 Topic 展示，可保留 |
| SensorFrequency | 自动发现传感器 Topic，按前端接收时间计算滚动频率 | 只能作为接收侧辅助指标 |
| DirectH265Video | H.265 裸流或 JPEG 帧直播放 | 低开销专用显示 |
| BMap | 消费 LocationFix 并在百度地图显示 | 地图专用 Panel |
| RawMessagesVirtual | 虚拟化大型消息树 | 纯前端性能优化 |
| PlaybackPerformance | 汇总回放和渲染指标 | 前端性能诊断 |

## 7. 布局和当前页面

- 默认顶层 Tab：Drive、Perception、PNC、NN Monitor。
- PNC 内部有 Planning、Latency 二级 Tab。
- 默认布局由 `autodrive-layouts.json` 分发，并通过 layout version 触发升级提示。
- 当前 bundled layout version 为 35；默认 3D 相机 `phi=0`，统一为完全俯视。

## 8. 车端分发与交付现状

### 当前实际方式

项目当前整套车端分发仍以**人工 copy 构建产物到车辆**为主。这是现有运维流程，不是自动发布系统。仓库中虽然存在 `.deb` 打包、H265 安装器和部分 postinst 逻辑，但没有发现覆盖“构建 → 车辆选择 → 批量下发 → 校验 → 启动 → 回滚 → 结果回传”的统一车辆发布流水线。

### H265 与整套应用分发的区别

- H265 Chrome 安装器解决的是目标机浏览器启动参数、VAAPI runtime 和桌面入口，不等于整套 Lichtblick 自动发布。
- Electron `.deb` 能安装依赖和资源，也不等于已经具备车辆批量分发、版本审计和回滚。
- 手动 copy 后需要人工确认目标路径、权限、依赖、版本和进程重启，容易出现车辆间版本不一致。

### 当前缺少的交付记录

- 构建 commit、应用版本、layout version 和 schema version 的绑定。
- 构建产物 hash、目标车型/车辆、操作人和时间。
- copy 目标路径、覆盖策略、服务重启步骤和验证结果。
- 失败车辆清单、回滚包和回滚结果。
- H265 runtime 的 Ubuntu/架构/驱动适配结果。

在自动分发系统完成前，每次人工下发至少应保留上述记录，并在 AppBar 显示的版本号之外增加构建 commit 或产物标识。

## 9. 后续新增实现的登记模板

```text
实现名称：
状态：已实现 / 部分实现 / 人工流程 / 建议迁移
输入 Topic / Schema：
处理位置：入口 / Player / Converter / SceneExtension / Panel / 部署脚本
实际处理算法：
输出 Topic / Schema / Panel：
配置与默认值：
解决的问题：
已知限制和可靠性：
部署或分发方式：
源码与详细 feature 文档：
最后验证环境和日期：
```
