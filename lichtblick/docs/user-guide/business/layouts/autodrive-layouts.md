---
title: 自动驾驶默认布局
feature_id: autodrive-layouts
order: 1
source_paths:
  - packages/suite-web/public/autodrive-layouts.json
  - packages/suite-base/src/providers/CurrentLayoutProvider/
ai:
  capabilities:
    - layout.create
---

# 自动驾驶默认布局

![自动驾驶布局中的 Drive、Perception 与 PNC Tab](../../images/layout-default.png)

## 功能是什么

自动驾驶默认布局是一套随 Lichtblick 内置的业务工作区。它把常用的 3D 可视化、摄像头、规划控制曲线、传感器诊断和软件错误信息预先排好，打开数据源后可以直接开始回放和排查，不需要从空布局逐个添加面板。

默认布局由 `autodrive-layouts.json` 描述。当前布局版本为 `64`，应用版本与布局版本是两套独立的版本号：应用版本用于标识 Lichtblick/Dviz 构建版本，布局版本用于判断是否需要升级默认布局。

默认布局的顶层包含 4 个 Tab：`Drive`、`Perception`、`PNC` 和 `NN Monitor`。诊断内容不是独立的第五个 Tab，而是分布在 `Drive`、`PNC` 和 `NN Monitor` 的子面板中。

## 默认布局包含什么

### Drive：驾驶总览

Drive 面向日常回放和驾驶状态总览，默认布局从左到右包含以下内容：

| 区域         | 默认内容                                                                                           | 主要用途                                                 |
| ------------ | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 3D           | 车辆跟随视角、车辆模型、轨迹历史、感知障碍物、预测轨迹、车道线、红绿灯、收费站、规划轨迹和安全信息 | 快速判断车辆周围环境、规划结果和控制状态                 |
| 状态面板     | `StatusPanel`                                                                                      | 汇总显示车端状态信息；在不支持该面板的平台上会被自动移除 |
| 数据采集调试 | `DataCollectionDebug`                                                                              | 查看数据采集/录制状态和调试信息；HTTPS 云端通常不会显示  |
| H.265 视频   | `/data_interface/sensor/front_wide_camera/image_h265compressed`                                    | 查看前视广角摄像头视频                                   |
| CPU 曲线     | `/cpu_resmon.sys_master_cpu_usage`、`/cpu_resmon.sys_slave_cpu_usage`                              | 对比主板和从板 CPU 使用率                                |
| 软件错误     | `/software_error.errors`                                                                           | 按时间查看软件错误、级别、模块和详细信息                 |

Drive 的 3D 面板默认使用 `vehicle` 作为 `fixed frame` 和跟随坐标系，使用正交投影的俯视视角。默认打开的典型图层包括：

- `ego_model` 和 `track_history`；
- `/perception/em/obstacles` 的障碍物主体；`measurement` 和 `polygon` 等调试几何默认关闭；
- `/perception/em/prediction` 的预测轨迹；
- `/perception/em/lanes` 的车道线和 `stop_line`；
- `traffic_light_state`、`toll_gate_state` 和 `safety_aeb_targets`；
- `/pnc/planning` 的候选轨迹以及 `/map/routing`；
- 主板和从板的 `/slave/...` 对应图层。

顶部的信息覆盖层默认显示 `Chassis`、`Planning`、`Control` 三列，右下角显示 `Safety Control`、`Safety Monitor`、`Safety Guardian 报警` 和 `Safety Guardian 控制`。这些覆盖层是前端从原始业务 Topic 组合出的显示项，不代表数据源中一定存在同名后端 Topic。

### Perception：感知数据

Perception 面向感知算法调试和多传感器数据查看，默认包含：

| 区域         | 默认内容                                                         | 主要用途                         |
| ------------ | ---------------------------------------------------------------- | -------------------------------- |
| 3D           | EM 障碍物、预测、车道线、OCC 多边形、NN 目标、点云和感知辅助图层 | 对比不同感知算法输出及其空间位置 |
| H.265 视频 1 | `/data_interface/sensor/front_long_camera/image_h265compressed`  | 查看前视远距摄像头               |
| H.265 视频 2 | `/data_interface/sensor/front_wide_camera/image_h265compressed`  | 查看前视广角摄像头               |
| 减速度曲线   | `/pnc/control.decelerate`                                        | 查看控制输出中的减速度变化       |
| 速度曲线     | `/pnc/control.speed`                                             | 查看控制输出中的速度变化         |

Perception 的 3D 面板默认打开或配置了以下感知入口：

- `/perception/em/obstacles`、`/perception/em/prediction`、`/perception/em/lanes`；
- `/perception/em/occ_polygons`、`/perception/nn/vocc_polygons` 和 OCC 目标图层；
- `/perception/nn/fuod`、`/perception/nn/lod` 等 NN 目标 Topic，并按 `score > 0` 设置对象过滤；
- `/data_interface/sensor/front_long_lidar/pointcloud` 等点云 Topic，默认使用 `intensity` 字段和 `turbo` 色图；
- `/pnc/ref_lines` 的 `refline_turn`，用于查看参考线变道方向提示；
- 从板对应的感知、规划和点云 Topic。

### PNC：规划与控制

PNC 面向规划、控制和延迟分析。主视图为 3D 面板，旁边是一个嵌套 Tab：

| 子 Tab   | 面板            | 数据                                              |
| -------- | --------------- | ------------------------------------------------- |
| Planning | `DynamicCharts` | `/pnc/planning.debug.charts` 中描述的规划调试图表 |
| Latency  | 3 个 `Plot`     | 规划总耗时、规划节点耗时、控制节点耗时            |

PNC 3D 面板默认打开：

- `/pnc/planning` 的候选轨迹、主决策、目标决策和路径锚点；
- `/pnc/ref_lines` 的 `current_lane`、`other_lane` 和 `refline_turn`；
- `/perception/em/prediction` 的预测轨迹；
- `/map/routing`、`/pnc/safety_control` 以及对应的 `/slave/...` Topic。

控制调试的 `/pnc/control_debug` 已经配置了各个 namespace，但整体默认关闭。需要查看匹配点、规划轨迹、重采样轨迹或预测轨迹时，应在 3D 面板左侧设置树中打开该 Topic，再按需打开对应 namespace。

### NN Monitor：感知诊断

NN Monitor 用于同时观察 NN 感知输出和传感器频率，默认包含：

| 区域       | 默认内容                                                                                  | 主要用途                                         |
| ---------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 3D         | NN 目标、OCC、AVM edge、交通灯、车辆和点云/雷达图层                                       | 检查 NN 输出是否存在、位置是否合理、坐标是否正确 |
| 传感器频率 | `SensorFrequency`，时间窗口 5 秒，最多保留 240 个采样点                                   | 查看传感器发布频率和断流情况                     |
| 原始消息   | `RawMessages`，默认路径 `/data_interface/sensor/front_long_lidar/pointcloud.header.stamp` | 检查 LiDAR 消息时间戳是否持续更新                |

NN Monitor 的 3D 面板默认配置了 `/perception/nn/fuod`、`lod`、`fu25d`、`tan`、`tlr`、`vld`、`avm_edge`、`occ` 和 `vocc_polygons` 等入口。不同数据源不一定同时提供这些 Topic；没有对应消息时，图层会保留在设置树中，但场景中不会产生图元。

## 如何进入和切换

### 新用户首次打开

当本地没有任何已保存布局时，应用启动流程会：

1. 尝试加载内置的 `autodrive-layouts.json`；
2. 根据当前平台删除不可用的面板；
3. 创建一个名为 `Default` 的本地布局；
4. 自动切换到该布局。

如果 JSON 加载失败，应用会回退到代码内置的基础布局。此时仍可以使用布局，但面板数量和业务预配置可能少于完整默认布局。

### 已有布局时切换

点击 AppBar 中间的当前布局名称，打开布局列表后选择 `Default` 或 `Default v{N}`。切换布局会整体替换当前的面板排布、面板配置、Topic 显隐和 `Plot` 路径；不会只切换当前 Tab。

如果用户资料中记录了上次使用的布局，应用优先恢复该布局。已有布局不会因为新版本内置了默认布局就被静默覆盖，避免用户之前调整的面板位置和 Topic 配置丢失。

### 恢复当前布局为默认布局

AppBar 右侧的循环箭头按钮标题为**恢复默认布局**。点击后会：

- 重新加载当前版本的 bundled 默认布局；
- 保留当前布局的名称和 ID，只替换其内容；
- 清除当前选中的面板，重新创建默认布局中的面板树；
- 清理已经不存在于默认布局中的共享面板状态；
- 将布局标记为已编辑并保存。

这是覆盖当前布局内容的操作。如果希望保留当前布局的自定义版本，建议先在布局菜单中复制或导出，再点击恢复。

## 默认布局升级

默认布局带有独立的 `LayoutData.version`。当应用检测到 bundled 默认布局版本高于用户已经接受的版本时，会显示**默认布局已更新**提示。

- 点击**升级到新布局**：创建新的 `Default v{N}` 布局并切换过去，原布局保留；
- 点击**保留当前布局**：继续使用当前布局，并记录已经处理过的默认布局版本；同一版本不会在每次启动时重复提示；
- 以后 bundled 默认布局出现更高版本时，仍可能再次提示升级。

布局升级不是应用版本升级。即使应用版本没有变化，只要 bundled JSON 的布局结构发生了需要推送的调整，也可以触发该提示。

## 平台差异和板卡数据

默认 JSON 由 Web、Electron 和车端环境共用，但不同平台会在加载时裁剪面板：

- `StatusPanel` 和 `DataCollectionDebug` 标记为 `hideOnHttps`，HTTPS 云端通常不会显示；
- 标记为 `desktopOnly` 的面板在非桌面环境会被删除；
- 被裁剪的面板不仅不会渲染，也不会继续出现在当前布局的面板树中；
- H.265 面板是否有画面还取决于数据源是否提供对应的 `image_h265compressed` Topic，以及浏览器/桌面运行环境是否支持解码。

默认布局同时为主板和从板保留 `/slave/...` Topic 配置。使用 AppBar 的**主/从板卡数据**切换按钮时，3D 面板会根据当前板卡模式使用对应 Topic；从板 Topic 不存在时，不会凭空生成数据。板卡切换的详细说明见[从板可视化](../3d-visualization/common/multi-board)。

## 常见问题排查

### 没有自动进入默认布局

确认本地是否已经存在布局。默认布局只在没有可用布局时自动创建；如果之前打开过应用，应用通常会恢复用户资料中的上次布局。可以通过布局列表选择 `Default`，或使用 AppBar 的**恢复默认布局**按钮。

### Tab 存在，但面板是空的

默认布局只保存面板和 Topic 配置，不会生成数据。按以下顺序检查：

1. 数据源是否连接成功，播放时间是否位于消息时间范围内；
2. 左侧设置树中显示的 Topic 是否与当前数据源完全一致；
3. 3D 面板的 `fixed frame`、TF 和消息中的 `frame_id` 是否能够连通；
4. 当前 Topic 或 namespace 是否被关闭；
5. 是否因为 HTTPS/桌面平台裁剪了对应面板；
6. 是否加载了旧布局，导致新 Topic 还没有被加入配置。

### 3D 场景只有网格，没有图元

检查 Topic 是否真的有消息、固定坐标系是否存在，以及是否需要切换主板/从板模式。默认布局中的部分调试 namespace（例如障碍物 `measurement`、`polygon`）是有意关闭的，可以在 Topic 设置中重新打开。没有 TF 时，消息即使存在也可能无法渲染到当前坐标系。

### NN Monitor 的频率面板没有曲线

`SensorFrequency` 需要可持续接收传感器 Topic。播放已经结束、当前时间不在消息范围内、Topic 名称不匹配或消息间隔过长，都会导致曲线为空或只显示少量采样点。原始消息面板可用于确认对应 `header.stamp` 是否持续变化。

### 出现“布局版本不兼容”

通常表示当前布局来自更高版本的 Lichtblick。先升级应用；如果 bundled 默认布局版本足够新，应用会提供**升级到新布局**按钮。不要直接用旧版本打开并覆盖该布局，以免丢失新版本使用的面板配置字段。

### H.265 面板显示等待帧或黑屏

确认配置中的 Topic 是 H.265 压缩图像 Topic，而不是普通 `Image` 或 `CompressedImage`。同时检查数据源是否包含关键帧、播放时间是否已经进入视频消息范围，以及当前运行环境的 H.265 解码能力。需要查看普通图像时，应使用[图像面板](../panels/image-panel)。

## 修改默认布局与个人布局

默认布局文件位于：

```text
packages/suite-web/public/autodrive-layouts.json
```

它描述 `configById`、`layout`、`globalVariables`、`userNodes`、`playbackConfig` 和 `version`。其中：

- `layout` 指向根面板或根 Tab；
- `configById` 保存每个面板的配置，以及 Tab 的嵌套关系；
- 3D 面板的 `topics` 保存 Topic 显隐、namespace 显隐和对象过滤；
- Plot 的 `paths` 保存曲线字段、时间基准、颜色和标签；
- `version` 用于判断是否向已有用户推送默认布局升级。

普通用户不需要直接编辑 JSON。建议通过界面调整布局，然后使用布局菜单中的保存、复制、导入和导出功能管理个人布局。布局的本地保存、云端同步和 JSON 导入导出见[布局存储与同步](./layout-storage)。

## 技术备注

- Web 端通过 `fetch("./autodrive-layouts.json")` 读取 bundled 文件；Electron 构建通过 `CopyPlugin` 将该文件复制到 renderer 输出目录。
- 默认布局加载失败时回退到内置 `defaultLayout`，因此应用不会因为 JSON 不可访问而完全无法启动。
- 加载 bundled 布局、恢复默认布局和恢复已有布局时，都会按当前平台的 `desktopOnly` 与 `hideOnHttps` 规则移除不可用面板。
- 默认布局升级会新建布局，不覆盖旧布局；“恢复默认布局”则是在当前布局 ID 上替换内容，两者行为不同。
- 功能实现细节见仓库中的 `docs/features/autodrive-layouts/` feature 文档。
