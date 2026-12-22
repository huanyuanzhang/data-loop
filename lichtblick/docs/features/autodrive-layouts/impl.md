# Autodrive 默认布局 — 实现细节

> 产品思考见 [design.md](./design.md)；功能概览见 [README.md](./README.md)

## 代码入口

| 文件                                                                                                          | 作用                                                                                                   |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `packages/suite-web/public/autodrive-layouts.json`                                                            | 默认布局的原始 LayoutData                                                                              |
| `packages/suite-base/src/providers/CurrentLayoutProvider/index.tsx`                                           | 初始化时 fetch JSON 并作为新用户默认布局                                                               |
| `packages/suite-desktop/src/webpackRendererConfig.ts`                                                         | 通过 CopyPlugin 复制 JSON 到 desktop renderer 输出目录                                                 |
| `packages/suite-base/src/messageConverters/laneAndPathConverters.ts`                                          | `/perception/em/lanes.lane_info[]` → `/perception/em/lanes` 下的 `stop_line` / `stop_line_info` marker |
| `packages/suite-base/src/panels/ThreeDeeRender/renderables/{TrafficLights,TollGates,TrafficControlShared}.ts` | 直接订阅原始 topic，注入 `traffic_light_state` / `toll_gate_state` synthetic marker topic              |
| `packages/suite-base/src/messageConverters/pncConverters.ts`                                                  | PNC 原始 topic → MarkerArray 转换器（routing、ref_lines、safety；control_debug converter 暂未注册）    |
| `packages/suite-base/src/messageConverters/builtinConverters.ts`                                              | 所有内置 converter 的注册入口                                                                          |

## 注入链路

```text
CurrentLayoutProvider.useAsync (init)
  → getUserProfile() → currentLayoutId
  → loadDefaultLayouts() (现有 loaders)
  → layoutManager.getLayouts()
  → ── 有 currentLayoutId → 恢复用户布局 ──
  → ── 有现有 layouts → 选第一个 ──
  → ── 全新用户 ──
      → fetch("./autodrive-layouts.json")
        → 成功 → 用 JSON 数据创建布局
        → 失败 → 用内置 defaultLayout 回退
      → saveNewLayout({ name: "Default", data: ... })
      → setSelectedLayoutId()
```

关键逻辑在 `CurrentLayoutProvider/index.tsx` 的 `useAsync` 末尾：

```ts
// 仅在没有任何已有布局时才走到这里
let initialData = defaultLayout;
try {
  const resp = await fetch("./autodrive-layouts.json");
  if (resp.ok) {
    initialData = (await resp.json()) as LayoutData;
  }
} catch {
  // silently fall through to defaultLayout
}
const newLayout = await layoutManager.saveNewLayout({
  name: "Default",
  data: initialData,
  permission: "CREATOR_WRITE",
});
await setSelectedLayoutId(newLayout.id);
```

## 一键恢复默认布局

`CurrentLayoutProvider` 现在暴露 `resetCurrentLayoutToDefault()` action，供 `AppBar` 右侧工具区按钮直接调用：

```text
AppBar.reset-default-layout-button
  → CurrentLayoutActions.resetCurrentLayoutToDefault()
    → fetch("./autodrive-layouts.json", { cache: "no-store" })
      → 失败时回退到内置 defaultLayout
    → setLayoutState(selectedLayout = bundledDefault, edited = true)
    → CurrentLayoutSyncAdapter 节流写回 layoutManager.updateLayout()
```

- **不新建 layout**：保留当前 layout id/name，只把当前 working copy 内容替换成默认布局
- **会清空当前选中的 panel**：避免旧 panel id 在默认布局中不存在时残留脏选择状态
- **sharedPanelState 按新布局裁剪**：只保留默认布局里仍存在的 panel type 对应 transient state
- **会强制 remount `PanelLayout` 子树**：确保旧面板先完整卸载并清空 MessagePipeline 订阅，再按默认布局重新建立 topic 订阅

## 布局内容

### 3D 视角预设

`CameraStateSettings` 在 3D 面板的 View 设置中提供前、后、左、右、俯视、仰视、等轴测和四个斜视预设。预设只写入 `cameraState.phi` 与 `cameraState.thetaOffset`；用户拖拽相机或修改相机参数后自动恢复为 `Custom`。视角预设不包含测距辅助圆，后者不属于默认布局功能。

默认 Drive / Perception / PNC / NN Monitor 的 3D 面板均以 `cameraState.perspective=false` 启动，使用正交 2D 俯视投影；3D Panel 的图层、平移、缩放与 View 设置保持可用，用户可随时切回透视相机。离线回退 `defaultLayout` 的基础面板采用相同模式。

默认 Drive / Perception / PNC / NN Monitor 的 3D 面板均设置 `scene.labelScaleMode="world"`，使 TEXT_VIEW_FACING 标签使用世界尺寸、随地图缩放同步缩放；并统一设置 `scene.labelWorldFontSize=0.3m`，降低标签对近处障碍物的遮挡。所有面板的 `scene.labelScaleFactor` 均为 `1`。离线加载内置 `defaultLayout` 时，基础 3D 面板保持既有的 `1m` 配置。

四个默认 3D 面板均将 `/perception/em/obstacles` 的 `measurement` 和 `polygon` namespace 设为隐藏，保留 box、edge、label 等主障碍物信息；用户可在对应 topic 的 3D 图层设置中单独重新开启这些调试几何。

使用 Tab 面板（`Tab!main`）组织五个视图：

### Drive（驾驶视图）

- 3D 场景 (`3D!drive3d`) — 跟随车辆位姿
- `/perception/em/lanes` 默认增加 `stop_line` namespace；`stop_line_info` 文本默认隐藏
- `traffic_light_state` 默认打开 `traffic_light`，隐藏 `traffic_light_info`
- `toll_gate_state` 默认打开 `toll_gate`，隐藏 `toll_gate_info`
- `/pnc/ref_lines` 在 Drive 默认整体关闭，避免顶层开启而所有子 namespace 关闭；Perception 只打开 `refline_turn`，PNC 同时打开 `current_lane`、`other_lane` 与 `refline_turn`
- 信息覆盖层：顶部保留 `Chassis / Planning / Control` 三列，右下角新增 `Safety Control / Safety Monitor / Safety Guardian 报警 / Safety Guardian 控制` 四张卡片，同一行并排显示
- Safety Control / Safety Monitor 正常态统一使用 overlay 默认色 `#90a4ae`；Safety Control 报警仍为红色，Safety Monitor 报警仍为橙色
- layout 默认改用 `/__lichtblick/overlay/*.text` path，但仍兼容旧 `/debug_tool/*_overlay.text`；两者都由网页端按 C++ `planning_debug_tool` 逻辑从原始 topic 本地组合
- 右下角两列使用 `position: "bottom-right"` 单独分组渲染，保留独立分区，同时增加离右/下边缘的留白和卡片内边距，减少贴边感
- `Safety Control / Safety Monitor` 是否“明显变化”取决于原始 safety topic；在部分回放包里，多数字段长期为 0，主要可见变化是 `sequence number`
- Drive 右侧图像面板使用 `DirectH265Video!396q3hm`，默认订阅 `/data_interface/sensor/front_wide_camera/image_h265compressed`；H.265 优先走 WebCodecs 视频轨道，不支持时在同一面板自动回退 MSE，JPEG 继续使用 `<img>` 渲染
- 应用顶部 AppBar 显示 `dviz版本`，值来自构建时注入的根 `package.json.version`；左侧的智驾版本提示
  partial 订阅 `/app_version`，并从 `data` 第一个下划线前提取发布版本
- 仪表盘：Gauge(速度/目标速度) + Indicator(紧急制动/风险等级) + Plot(信号曲线) + StateTransitions(挡位/转向/风险/错误码)
- Drive 页 CPU Plot (`Plot!nmopwr`) 默认配置 `followingViewWidth: 60`，以最新数据时间为右端保持 60 秒窗口，并随 bridge 实时数据自动向前滚动；当曲线使用 `messageTimestamp` / `headerStamp` 时，窗口跟随最新消息时间而不是 bridge 的 `/clock` 或系统当前时间。Drive 和 CECE 页 CPU Plot (`Plot!ceceCpuUsage`) 使用 CPU 消息体的 `timestamp`（纳秒 UTC）作为曲线时间，横轴按应用时区显示 `时:分:秒.毫秒`（`HH:mm:ss.SSS`）。Plot 内部仍使用相对 `startTime` 的秒数绘图，tick formatter 会在显示时用完整 `Time { sec, nsec }` 起始时间还原时间，并通过应用时区转换显示，仅影响这两个 CPU 布局项
- 顶部 AppBar 的 bridge 结束时间保留日期和时区，但使用 `YYYY-MM-DD HH:mm:ss.SSS z` 24 小时格式，不显示 AM/PM。

CPU Plot 使用 `messageTimestamp` 时，Plot 的普通订阅和历史范围订阅都会保留消息体顶层 `timestamp` 字段；否则字段裁剪后只能得到利用率值，无法恢复 CPU 消息的原始时间。原始值仍按 UTC 纳秒解析，显示层跟随应用时区。

### Perception（感知视图）

- 双摄像头均使用 Direct 面板：前视长焦 (`DirectH265Video!21envx4`) / 前视广角 (`DirectH265Video!z6cq60`)，分别订阅对应的 `image_h265compressed` topic
- 3D 场景 (`3D!perception3d`) — 感知专属，展示 em obstacles/lanes/prediction、nn/lod
- Drive 视图 (`3D!drive3d`) 中的 `/perception/em/prediction` 隐藏 `heading` namespace，保留其他预测元素显示；Perception、PNC 和 NN Monitor 不变
- `/perception/em/prediction` 显式启用 `prediction_trajectory` namespace，和预测轨迹
  converter 的 namespace 保持一致；原始 `/perception/em/predictionleadervehicle` 通用诊断层
  默认关闭，由默认开启的 synthetic `lead_vehicle_model` 显示按 PSC 选中的唯一领航车，避免
  全量 prediction 轨迹与领航车模型轨迹重复；预测障碍物
  在 Perception 视图默认打开 `box` 与 `label`，对齐 RViz 默认同时显示预测框、预测轨迹和信息标签的行为；
  Drive 视图只默认显示预测框和轨迹，不显示 prediction label，避免驾驶视图标签过密。
- `/perception/em/lanes` 同步暴露 `stop_line` namespace，方便在感知视角直接观察 lane center 与 stop line
- `traffic_light_state` / `toll_gate_state` 同步打开，方便直接观察当前灯态和收费杆状态
- `/pnc/ref_lines` 在 Perception 默认只打开 `refline_turn` namespace，方便同步观察变道提示，不额外铺满整套参考线
- Table: `/software_error.errors` 错误列表，默认按 `stamp_us / error / level / name / info / module_str / soc_id` 排列；`stamp_us` 按应用时区显示为 `HH:mm:ss.SSSSSS`
- Table 错误缓存：按 `stamp_us` 降序展示并保留最近 50 条记录；同一 `error + level + name` 在 2 分钟内只保留最早一条，超过 2 分钟后再次记录
- Table 错误详情：主行中的 `info` 保持单行省略；点击行首展开按钮后，在主行下方新增跨列详情行完整展示 `info`，不改变主行高度
- Drive 3D 面板默认开启渲染统计，并直接显示 FPS 面板；Perception / PNC 保持关闭
- Raw Messages: nn objects + lanes

### PNC（规划控制视图）

- 3D 场景 (`3D!pnc3d`) — PNC 专属，展示 routing、planning、ref_lines；control_debug converter 当前未注册，默认不显示
- `/pnc/control_debug` 保留 namespace 配置但默认关闭，待 converter 重新注册并确认数据源后再开启
- `/perception/em/lanes` 默认启用 `stop_line` namespace；停线位置直接来自 `lane_info.roadmark_* / mark_center / pts_center / curve_center / width`
- `traffic_light_state` / `toll_gate_state` 默认启用；两者都由独立 `SceneExtension` 注入，不再塞回 `/perception/em/lanes`
- `/pnc/ref_lines` 默认打开 `current_lane`、`other_lane` 与 `refline_turn` namespace，完整展示主/候选参考线及变道提示
- 右侧直接展示二级 Tab，不再保留头部 Gauge(速度/目标速度)
- 二级 Tab: `Planning / Latency`
- `Planning`：直接挂载 `DynamicCharts!pncPlanningDebugCharts`，`topicPath=/pnc/planning.debug.charts`；面板会按 chart 数组自动增减子图，并直接消费每个 chart 自带的 `title / lines / polygons / options`，普通面板单列并带纵向滚动条、全屏后三列，单图高度最小 300px
- `Latency`：planning 总耗时与 task breakdown、control 总耗时与 task breakdown

### NN Monitor（感知诊断视图）

- 左侧 `3D!nnMonitor3d`：NN 感知、OCC、lidar、radar 和 EM obstacles。
- `/perception/nn/avm_edge` 复用 VLD 的默认可见性策略：Drive、Perception 默认关闭，NN Monitor 默认开启；AVM 仅显示原始 points，旧 `/perception/nn/avm` 已废弃。
- `/perception/em/vocc_polygons` 与 `/perception/em/occ_polygons` 使用相同的默认展示方式：显示 `polygon` 轮廓，隐藏 `polygon_fill` 和 `label`。
- `/perception/nn/vocc_polygons` 使用 `perception_em_msgs.msg.OccPolygons` converter 展示 `occ_polygons[].points[]`：默认显示 `polygon` 轮廓和 `polygon_fill`。
- 右上 `SensorFrequency!nnMonitorFrequency`：自动发现 camera/lidar/radar topic 并显示滚动频率。
- 右下 `RawMessages!nnMonitorLidarTimestamp`：显示 front long lidar 的 `header.stamp`。

### 诊断面板（车辆状态汇总）

- `StatusPanel!ceceStatusPanel`：汇总车辆与传感器、系统节点、资源与数据、编队与功能、版本与车辆参数状态。
- 面板预置在 Drive 左侧 3D 面板下方，同时仍可从新增 Panel 目录单独添加。
- `DataCollectionDebug!debugTool` 预置在 Drive 右侧图像面板上方；HTTPS 云端加载布局时按 `hideOnHttps` 规则移除该面板。

## Routing 转换器

`routingConverter` 在 `pncConverters.ts:357`，将 `routing_msgs.msg.RoutingInfo`（topic: `/map/routing`）转换为 `visualization_msgs.msg.MarkerArray`。

### 对齐 C++ 参考

对标 `planning_debug_tool.cpp` 的 `PublishRouting()`：

| 项目       | C++ 参考                         | 前端实现                                             |
| ---------- | -------------------------------- | ---------------------------------------------------- |
| 输入 topic | `/map/routing`                   | `/map/routing`                                       |
| 消息类型   | `routing_msgs::msg::RoutingInfo` | `routing_msgs.msg.RoutingInfo`                       |
| 输出类型   | 单个 `Marker` (TEXT_VIEW_FACING) | `MarkerArray` (TEXT_VIEW_FACING, ns="routing")       |
| 方向文字   | direction=1→"L", 2→"R", 其他→"S" | 相同                                                 |
| 颜色       | 橙色 `rgb(255, 140, 0)`          | 相同 `{r:1, g:140/255, b:0}`                         |
| frame_id   | `"vehicle"`                      | `"vehicle"`                                          |
| 位置       | mercator 偏移旋转到 vehicle 系   | 暂固定 vehicle 系 (0, 0, 5)，待后续接入 localization |

### C++ 组合逻辑（debug_tool → /debug_tool/viz/routing）

`planning_debug_tool` 订阅两个 topic，每 50Hz 合成一次 Marker：

```
输入:
  /map/routing          → routing_msgs::msg::RoutingInfo { mercator_x, mercator_y, direction }
  /localization/output  → LocalizeOutput { global_localize_result.global_level { mercator_x, mercator_y, yaw } }

输出:
  /debug_tool/viz/routing → visualization_msgs::msg::Marker (单条, TEXT_VIEW_FACING)
```

**坐标变换**（将 routing 终点从全局 mercator 转换到 vehicle 系）：

```cpp
// 1. 计算 ego → routing 的 mercator 偏移
auto x_offset = routing.mercator_x - ego.mercator_x;
auto y_offset = routing.mercator_y - ego.mercator_y;

// 2. 用 ego yaw + 90° 旋转偏移到 vehicle 系
auto cos = std::cos(ego.yaw + M_PI_2);
auto sin = std::sin(ego.yaw + M_PI_2);
marker.pose.position.x = x_offset * cos + y_offset * sin - x_1_;  // x_1_=0 (默认)
marker.pose.position.y = y_offset * cos - x_offset * sin - y_1_;  // y_1_=0 (默认)
```

**Marker 属性**：

- `type`: `TEXT_VIEW_FACING`
- `frame_id`: `"vehicle"`（默认，`FLAGS_rviz_use_utm_coordinate=false` 时）
- `text`: `"L"` (direction=1) / `"R"` (2) / `"S"` (其他)
- `color`: `rgba(1.0, 0.549, 0.0, 1.0)` — 橙色
- `scale.z`: `3.0`（文字高度）
- 发布频率：50Hz（20ms timer）

**前端实现的关键差异**：

| 项目         | C++                             | 前端                        |
| ------------ | ------------------------------- | --------------------------- |
| 定位数据来源 | 直接订阅 `/localization/output` | converter 无法跨 topic 访问 |
| 坐标变换     | 每帧实时计算 mercator → vehicle | 暂无法实现，位置固定        |
| 输出频率     | 50Hz 定时发布                   | 收到 routing 消息时发布     |

**方向文字含义**：

- `L` — Left，左转
- `R` — Right，右转
- `S` — Straight，直行

`direction` 字段表示 routing 终点处车辆的行驶方向，原 C++ 将此文字显示在 routing 终点位置，供调试人员判断"前方路口要往哪拐"。

### 数据流

```text
/map/routing (routing_msgs.msg.RoutingInfo)
  → routingConverter.converter()
    → 提取 direction → "L"/"R"/"S"
    → 提取 remain_distance / total_distance
    → 构造 TEXT_VIEW_FACING marker (ns="routing")
  → 3D 面板渲染 (drive3d / pnc3d)
```

### 待改进

- **位置**：当前固定在 vehicle 系上方 5m，正确做法是读 localization 的 mercator 坐标 + yaw 计算 vehicle-frame 偏移后放置 marker
- **跨 topic 依赖**：converter 只能收单 topic 消息，无法直接拿到 `/localization/output` 的数据。需调研 globalVariables 或共享状态机制

## 维护要点

1. 替换 `autodrive-layouts.json` 即可更新默认布局，无需改代码或重新编译
2. JSON 必须是合法的 `LayoutData` 结构（含 `configById`、`globalVariables`、`userNodes`、`playbackConfig`、`layout`）
3. 已有用户不受影响 — 只有全新无布局的用户才会自动应用
4. Desktop 构建会通过 CopyPlugin 自动复制 JSON，不需要额外手动操作
5. PNC 的 `Planning` tab 当前依赖 `DynamicCharts` 面板消费 chart 描述数组；若上游字段从 `/topic.debug.charts` 迁移，只需改 layout/panel 配置里的 `topicPath`，不需要重写固定 Plot

## 版本升级流程

为了让已有用户也能拿到新版默认布局，引入版本化推送：

| 文件                                                                                         | 作用                                                           |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `packages/suite-web/public/autodrive-layouts.json`                                           | 顶层 `version` 字段标识 bundled 布局版本                       |
| `packages/suite-base/src/providers/CurrentLayoutProvider/constants.ts`                       | `MAX_SUPPORTED_LAYOUT_VERSION` 与 bundled 同步 bump            |
| `packages/suite-base/src/providers/CurrentLayoutProvider/index.tsx`                          | 加载布局后若 `version < MAX`，挂载升级 handler 并复用 Alert    |
| `packages/suite-base/src/providers/CurrentLayoutProvider/IncompatibleLayoutVersionAlert.tsx` | 新增 `onUpgrade?` prop，提供升级模式 UI（双按钮 + 升级文案）   |
| `packages/suite-base/src/i18n/{en,zh-CN}/incompatibleLayoutVersion.ts`                       | 新增 `upgradeTitle / upgradeText / upgradeButton / keepButton` |

### 触发规则

```text
CurrentLayoutProvider.setSelectedLayoutId
  → layoutManager.getLayout(id)
  → effectiveVersion = layout.baseline.data.version ?? 0
  → effectiveVersion < MAX_SUPPORTED_LAYOUT_VERSION
      → setUpgradeHandler(() => () => {...})  // 升级 handler
      → setIncompatibleLayoutVersionError(true)
  → effectiveVersion > MAX_SUPPORTED_LAYOUT_VERSION
      → 旧有"版本过新"拦截，仅显示 error 模式 Alert
```

- **version 为 undefined 时视为 0**：早于版本化机制创建的旧 Default 布局、用户自建的无版本布局都会被识别为"需要升级"，从而推送新版 bundled 布局。拒绝升级后下次启动仍会提示。

### 升级行为

点击升级按钮后：

1. `fetch("./autodrive-layouts.json", { cache: "no-store" })` 拉取 bundled JSON
2. `layoutManager.saveNewLayout({ name: "Default v{MAX}", data: bundled, permission: "CREATOR_WRITE" })`
3. `setSelectedLayoutId(newLayout.id)` 切换到新布局
4. 旧 Default 保留在布局列表，用户可手动合并/删除

### 注意事项

- **每次更新默认布局**：同步 bump `autodrive-layouts.json` 的 `version` 与 `MAX_SUPPORTED_LAYOUT_VERSION`（当前为 `61`），否则老用户不会收到提示
- **升级不会覆盖旧布局**：始终新建 `Default v{N}`，避免覆盖用户可能已自定义的 Default
- **用户拒绝升级**：下次启动仍会再弹一次（无 profile 级"已拒绝"记录），属于有意设计
- **fetch 失败静默降级**：升级流程网络失败时通过 snackbar 报错，不阻塞应用

## 平台专属面板裁剪

默认 JSON 由 HTTP 车端、HTTPS 云端和 Electron 共用。`CurrentLayoutProvider` 根据 `PanelInfo.desktopOnly` 与 `PanelInfo.hideOnHttps` 汇总当前环境不可用的面板，在加载 bundled 默认布局、恢复已有布局和重置默认布局时递归移除这些面板的顶层及 Tab 内嵌引用；面板目录使用相同规则隐藏对应面板，避免布局清理后仍可从 Add Panel 添加。

- 当前 bundled 布局版本为 `61`。Drive 与 Perception 的 3D 面板默认隐藏原始 `/perception/em/safety_related_obstacles`，启用 `AebTargets` 输出的 `safety_aeb_targets.aeb`。该层以 safety 固定槽位的 ID 关联普通 EM 障碍物，位置和 `showDebugObstacles` 过滤都与普通 EM 保持一致。Drive 左侧为 3D 与下方的 `StatusPanel`，右侧顶部为 `DataCollectionDebug`，其下为 H.265 图像、CPU 曲线与软件错误表。HTTPS 云端按 `hideOnHttps` 规则移除这两个面板；应用版本显示位于顶部 AppBar，不依赖 layout 配置。
