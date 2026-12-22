---
name: perception-3d-visualization
description: 感知数据 3D 可视化方案，涵盖感知目标、车道线和 NN OCC 的几何渲染与 Label 标注策略
status: done
owner: perception-team
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/messageConverters/markerHelpers.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/messageConverters/builtinConverters.ts
  - packages/suite-base/src/messageConverters/coordinateFrames.ts
  - packages/suite-base/src/players/normalizeMessageTimestamps.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/NNOccupancy.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/AebTargets.ts
  - packages/suite-base/src/panels/ThreeDeeRender/ros.ts
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/markers/RenderableLineStrip.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/markers/RenderableTextViewFacing.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
  - packages/suite-base/src/panels/ThreeDeeRender/Legend.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/SceneSettings.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TopicMarkers.ts
  - packages/suite-base/src/panels/ThreeDeeRender/IRenderer.ts
  - packages/suite-base/src/panels/ThreeDeeRender/ros.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/markers/RenderableTextViewFacing.ts
  - packages/suite-base/src/components/PanelExtensionAdapter/PanelExtensionAdapter.tsx
  - packages/suite-web/public/autodrive-layouts.json
  - packages/suite-base/src/providers/CurrentLayoutProvider/constants.ts
last_updated: 2026-09-23
---

# 感知数据 3D 可视化方案

> 用户帮助文档：[perception-3d-visualization 使用说明](../../user-guide/business/3d-visualization/perception/index.md)

> PNC 安全虚拟场景预测用户说明：[安全虚拟场景预测](../../user-guide/business/3d-visualization/pnc/pnc-safety-virtual-scene-prediction.md)

> 将车身坐标系下的感知数据转换为 `visualization_msgs.msg.MarkerArray`，在 3D Panel 中渲染几何 + Label。

## 架构

```
感知消息 → MessageConverter → visualization_msgs.msg.MarkerArray → 3D Panel
              ├── 几何层: cubes / arrows / lines / spheres
              └── Label 层: TEXT_VIEW_FACING
```

## 消息索引

| 优先级 | 消息                   | Proto 来源         | 文档                                                                     | 几何                                                     | Label                                                 |
| ------ | ---------------------- | ------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------- | ----------------------------------------------------- |
| **P0** | EmObstacles            | perception_em_msgs | [messages/EmObstacles.md](messages/EmObstacles.md)                       | bbox + heading/velocity + polygon + trajectory + spheres | Dreamview 风格短标签 + 次级信息面板                   |
| **P0** | OccObstacles           | perception_em_msgs | [messages/OccObstacles.md](messages/OccObstacles.md)                     | filled footprint + outline + heading/velocity + accel    | Dreamview 风格短标签 + footprint 摘要                 |
| **P0** | EmLanes                | perception_em_msgs | [messages/EmLanes.md](messages/EmLanes.md)                               | lane lines + center lines + boundary + stop line         | 车道线标签 + STOP_LINE                                |
| **P1** | PredictionObstacles    | perception_em_msgs | [messages/PredictionObstacles.md](messages/PredictionObstacles.md)       | EmObstacle + prediction trajectories                     | 短标签 + 轨迹概率层级                                 |
| **P1** | nn/Objects             | perception_nn_msgs | [messages/nn-Objects.md](messages/nn-Objects.md)                         | 3D bbox                                                  | ID + 距离 + score + 业务类型                          |
| **P1** | nn/LaneLines           | perception_nn_msgs | [messages/nn-LaneLines.md](messages/nn-LaneLines.md)                     | 3D lane lines                                            | ID + type + color                                     |
| **P1** | NN OCC                 | perception_nn_msgs | [messages/NNOccMsg.md](messages/NNOccMsg.md)                             | instanced 3D voxel cubes                                 | voxel state + score                                   |
| **P2** | SensorFrameMessage     | perception_em_msgs | [messages/SensorFrameMessage.md](messages/SensorFrameMessage.md)         | lidar=bbox, radar=sphere+velocity, multi-source merge    | lidar 按 type；LOD/FUOD 按来源固定色；radar: vx/vy/id |
| **P2** | PredictionLeadVehicles | perception_em_msgs | [messages/PredictionLeadVehicles.md](messages/PredictionLeadVehicles.md) | V2V marked obstacles + trajectories                      | V2V#ID + 距离/速度                                    |
| **P3** | TrailerDetection       | perception_em_msgs | [messages/TrailerDetection.md](messages/TrailerDetection.md)             | head/body contours                                       | TRAC/TRAILER + angle                                  |

## 分类版本与 topic 对照

以下对照来自实际录包。converter 仍以 schema 注册，topic 用于记录上游发布约定与 NN 来源样式，
不是运行时白名单。

| topic                                                                  | schema                           | 分类版本行为                                                                                           |
| ---------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `/perception/em/obstacles`                                             | `EmObstacles`                    | `type/sub_type` 按顶层 `common_header.version` 的 semver 区间解释                                      |
| `/perception/em/safety_related_obstacles` + `/perception/em/obstacles` | `EmObstacles`                    | `AebTargets` 从 safety 的零基下标 `1`、`3`、`5` 读取 ID，并关联普通 EM 障碍物生成 `safety_aeb_targets` |
| `/perception/em/prediction`                                            | `PredictionObstacles`            | 内嵌 `EmObstacle` 继承顶层版本                                                                         |
| `/pnc/safety/virtual_scene/prediction`                                 | `PredictionObstacles`            | 复用 prediction 几何和标签；box/edge 固定为醒目黄，轨迹保留速度渐变                                    |
| `/perception/em/predictionleadervehicle`                               | `PredictionLeadVehicles`         | 内嵌 `EmObstacle` 继承顶层版本                                                                         |
| `/perception/em/inner/obstacles`                                       | `SensorFrameMessage`             | `ObjectMessage.type/sub_type` 继承顶层版本；缓存对象保留自身版本                                       |
| `/perception/nn/fusion_occ`                                            | `SensorFrameMessage`             | 精确 topic 分派到 Fusion OCC 专用分支：只读 `objects`，不参与分类版本解析，与 inner 缓存/TTL 隔离      |
| `/perception/nn/fuod`、`/perception/nn/fu25d`、`/perception/nn/lod`    | `perception_nn_msgs.msg.Objects` | 旧版本沿用旧 NN type；`>=2.0.0 <3.0.0` 时 `type` 按新版 EM `ObjectSubType` 解释，来源颜色不变          |
| `/perception/em/occ_polygons`                                          | `OccObstacles`                   | 本次不改动，保留现有分类行为                                                                           |
| `/perception/em/inner/occ_polygons`、`/perception/nn/vocc_polygons`    | `OccPolygons`                    | 无 `type/sub_type`，不参与分类版本解析                                                                 |

当前分类规则采用显式半开区间：`<2.0.0` 使用 legacy，`>=2.0.0 <3.0.0` 使用 EM v2。无效、预发布或未登记主版本安全回退 legacy，并输出可诊断提示；新增主版本必须先登记映射，不能默认复用 v2。

## 公共样式约定

> 展示风格规范参考 [../visualconfig/README.md](../visualconfig/README.md)，当前默认视觉层级优先对齐 Apollo Dreamview 的“主信息前置”表达，而不是简单复刻 RViz 原始 marker。

### 颜色编码规范

参考 visualconfig 的设计决策表，统一颜色语义：

| 语义                  | RGBA                                                           | 应用场景                                                                                                 | 对齐 RViz Topic              |
| --------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------- |
| **OCC 多边形**        | (0, 1, 0, 1) 绿色；目标 (1, 0, 0, 1) 红色                      | `/perception/em/occ_polygons` / `*_target`，polygon 不按 type/sub_type 着色                              | 对齐 RViz `occ_polygons`     |
| **Inner/VOCC 多边形** | (1, 0.35, 0.1, 1) 橙色                                         | `/perception/em/inner/occ_polygons` / `/perception/nn/vocc_polygons`，仅表达点集轮廓                     | `OccPolygons` 共用 converter |
| **EM 障碍物框**       | 按 `type/sub_type` 语义色；安全 topic 为红橙色                 | `/perception/em/obstacles`，box/edge 按障碍物类型区分                                                    | Dreamview 类型色             |
| **预测障碍物框**      | (0, 1, 0, 0.7) 绿色                                            | `/perception/em/prediction`，默认关闭 box/edge，可手动开启；动态 box 使用 topic 固定色                   | 对齐 RViz `object_model`     |
| **安全虚拟预测框**    | (1, 0.84, 0, 0.7) 醒目黄色                                     | `/pnc/safety/virtual_scene/prediction`，默认关闭 box/edge，可手动开启；动态和静态框均固定为黄色          | 危险场景测试快速识别         |
| **预测障碍物轨迹**    | 蓝→红速度渐变                                                  | 预测模块输出，当前仅显示最高概率一条，线宽 0.6，alpha=0.6                                                | 颜色跟随速度                 |
| **静态物体**          | (0.5, 0.5, 0.5, 0.5) 灰色                                      | is_static=true                                                                                           | 状态覆盖                     |
| **领航车**            | 金色                                                           | `/perception/em/predictionleadervehicle`                                                                 | 独立图层                     |
| **朝向箭头**          | (1, 1, 1, 0.95) 白色                                           | heading / theta 指向                                                                                     | Dreamview 风格               |
| **主标签**            | (1, 0.9, 0.2, 0.98) 黄色                                       | ID + 距离 + 速度/类型                                                                                    | Dreamview 风格               |
| **车道中心线**        | (1, 0, 0, 0.2) 红色低透明度实线                                | lane_info.pts_center                                                                                     | `/debug_tool/viz/em_lanes`   |
| **Stop line**         | (1, 1, 1, 1) 白色                                              | lane_info.roadmark_id / roadmark_type / mark_center / width                                              | `/perception/em/lanes`       |
| **道路左边界**        | (1, 0, 0, 1) 红色不透明                                        | left_road_boundary                                                                                       | `/debug_tool/viz/em_lanes`   |
| **道路右边界**        | (0, 0, 1, 1) 蓝色不透明                                        | right_road_boundary                                                                                      | `/debug_tool/viz/em_lanes`   |
| **其他车道线**        | (1, 1, 1, 0.5) 白色半透明；紧急车道线 0.75                     | lane_mark.pts_vehicle_coord                                                                              | `/debug_tool/viz/em_lanes`   |
| **Lane ID 标签**      | (0, 1, 1, 0.6) 青色                                            | 车道线标识                                                                                               | `/debug_tool/viz/em_lanes`   |
| **速度箭头**          | 蓝→红速度渐变                                                  | velocity 矢量，按 0-35m/s 映射颜色、按速度拉长                                                           | 通用                         |
| **加速度箭头**        | (1, 0.5, 0, 1) 橙色                                            | acceleration 矢量                                                                                        | 通用                         |
| **历史轨迹**          | (0.5, 0.5, 1, 1) 蓝色不透明                                    | trajectory.trajectory_points，线宽 0.06                                                                  | EmObstacle                   |
| **AEB 标识**          | (1, 0.1, 0.1, 1) 红色 `AEB-T` 文本 + 黑色描边，白底 alpha 0.92 | safety 固定槽位的 ID 关联 `/perception/em/obstacles`，输出 `safety_aeb_targets`；图例为 `AEB-T 安全目标` | `safety_aeb_targets.aeb`     |

### 透明度层次设计

| 层级        | 透明度   | 用途                             | 理由                                             |
| ----------- | -------- | -------------------------------- | ------------------------------------------------ |
| 背景层      | 0.28     | 感知物体面填充                   | 仍保留透视关系，但比旧版更容易看清 box 填充      |
| 线条层      | 0.6-1.0  | 预测障碍物轨迹与道路边界         | 预测障碍物轨迹保持可见，边界仍保持清晰           |
| RViz 对齐层 | 0.2-0.75 | EM 中心线、普通/紧急车道标线     | 保留 RViz 的视觉层级，同时由屏幕空间宽度保证可见 |
| 中间层      | 0.5-0.6  | Lane ID 标签、预测面             | 可见但不突出                                     |
| 强调层      | 0.7-0.8  | 预测物体                         | 高可见性，关键信息                               |
| 最清晰层    | 1.0      | 速度箭头、加速度箭头、Info Label | 最关键动态信息                                   |

预测障碍物轨迹使用 `width=0.6`、`alpha=0.6`；自车规划轨迹保留原来的
`width=1.3`、`alpha=0.5`，领航车预测轨迹保留原来的 `width=0.85`、`alpha=1`。
EM 障碍物历史/拟合轨迹也保留原来的宽度和不透明度。道路边界仍保持较高
透明度以确保定位参照清晰。EM 中心线、普通车道标线和紧急车道标线分别保留 RViz 对齐的
`alpha=0.2/0.5/0.75`，并由 3D 线渲染器提供最小屏幕宽度，避免透明细线在深色主题下消失。

### Label 层公共属性

```yaml
字体大小: 感知主标签 / 传感器标签 / 车道标签统一 10px # billboard + scale_invariant，固定屏幕尺寸
布局: 单个合并多行标签
位置: bbox 顶部 + 0.7m，使用右侧锚点并向左偏移 14px # z + height + 0.7
主标签颜色: 黄色
```

### Label 文本组织原则

参考 visualconfig 的 [overlay-text-principles.md](../visualconfig/overlay-text-principles.md)：

1. **第一眼先看 ID 和距离**：主标签第一行显示 `#ID` / `V2V#ID` / `⚠ID`
2. **第二行收敛为关键动态信息**：优先显示 `距离 + 速度 + 类型`
3. **第三行补充信息**：跟踪时长、来源、置信度（已合并到同一标签）
4. **朝向单独用白色箭头表达**：从车头前方出发，不再把 heading 混进长文字
5. **预测障碍物轨迹复用 planning.traj 速度渐变**：仅显示最高概率轨迹，颜色按速度从蓝到红映射，线宽为 `0.6`、alpha 为 `0.6`；自车和领航车沿用各自原有宽度与透明度
6. **重点目标额外高亮**：lead vehicle 会额外生成 `focus` footprint，高于普通 bbox 层级
7. **Topic 感知前缀**：safety=⚠, inner=[inner], fuod=[FUOD], lod=[LOD], vld=[VLD], avm=[AVM]

### 3D 子分组

| ns               | 用途                                     |
| ---------------- | ---------------------------------------- |
| `label`          | 合并标签：ID + 距离/速度/类型 + 补充信息 |
| `focus`          | Dreamview 风格重点目标高亮 footprint     |
| `heading`        | 朝向箭头（从车头前方出发）               |
| `velocity`       | 速度矢量（从车头前方出发）               |
| `accel`          | 加速度矢量（从车头前方出发）             |
| `aeb`            | `safety_aeb_targets` 的 `AEB-T` 描边文本 |
| `stop_line`      | 停线几何立柱                             |
| `stop_line_info` | `STOP_LINE` 文本标签                     |

---

## 设计决策

| 决策               | 选择                                                                             | 理由                                                            |
| ------------------ | -------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 渲染数据格式       | `visualization_msgs.msg.MarkerArray`                                             | 与当前 converter / 面板 `ns` 显隐机制一致                       |
| 坐标系             | 车身坐标系 (frame_id="vehicle")                                                  | 感知数据天然坐标系，3D Panel 自动处理 TF                        |
| 立方体位置         | position.z + height/2                                                            | position 为底面中心（锚点）                                     |
| Label 布局         | 单个合并多行标签                                                                 | 避免 label + label_detail 双标签相互遮挡                        |
| Label 字体         | 固定屏幕字号（障碍物/传感器/车道统一 10px，billboard + scale_invariant）         | 缩放视角时保持稳定可读性，代价是近景更容易遮挡                  |
| 箭头起点           | 包围盒前向面（车头）                                                             | 从车头前方出发更直观，不被半透明填充遮挡                        |
| Topic 感知差异化   | `event.topic` 判断颜色/前缀                                                      | 同 schema 不同 topic 视觉可区分，方便调试对比                   |
| NN 目标颜色        | fuod/foud=橄榄/lod=青/fu25d=橙/默认白                                            | 按 topic 区分，box 不按 type 区分                               |
| NN frame_id 归一化 | 非 TF frame（如 `nn_models/*.hbm`）统一回落到 `vehicle`                          | 避免模型名被误当坐标系                                          |
| 颜色语义           | EM box 按 `type/sub_type` 语义色；Prediction box 按 topic 固定色，轨迹按速度渐变 | EM 目标需要直接区分障碍物类别；Prediction 保持状态/主题层级     |
| 透明度分层         | 0.2/0.5/0.7/1.0 四层                                                             | 层次分明，关键信息突出                                          |
| safety 颜色        | 红橙 (1, 0.27, 0.1) + ⚠ 前缀                                                    | 安全相关障碍物需要醒目警示                                      |
| safety AEB 标识    | safety 下标 `1`、`3`、`5` 的 ID 关联普通 EM 障碍物，并输出独立 `aeb` 描边文本    | 使用普通 EM 的位置、尺寸、debug 过滤；原始 topic 可单独打开排障 |
| inner 透明度       | fill 0.08 / edge 0.45                                                            | 半透明对比用，不影响主层可读性                                  |

## 子文档路由

| 文档                   | 内容                     |
| ---------------------- | ------------------------ |
| [design.md](design.md) | 产品思考 + 通用样式规范  |
| [impl.md](impl.md)     | 通用实现说明 + 已知坑    |
| [messages/](messages/) | 按消息类型拆分的详细文档 |

> 产品思考见 [design.md]，技术实现见 [impl.md]
