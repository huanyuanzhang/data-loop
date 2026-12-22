# 实现细节

> 产品思考见 [README.md]

## 数据流

```
XxxxMessage (proto bytes)
  → MessageConverter → Obj (JSON-like)
  → visualization_msgs.msg.MarkerArray
  → 3D Panel (TopicMarkers / Markers) 渲染
```

## 分类 taxonomy 与版本传播

`objectTaxonomy.ts` 是唯一的分类数值解释入口。它用 `semver` 将顶层
`common_header.version` 匹配到显式、非重叠的版本区间；当前支持 legacy（`<2.0.0`）和
EM v2（`>=2.0.0 <3.0.0`）。缺失版本保持 legacy；非法、预发布和未登记主版本同样安全回退
legacy，并由 converter 按版本值去重输出诊断。

EM obstacles、prediction、prediction lead vehicle 和 SensorFrame 的 `type/sub_type` 均使用该
context。FUOD/FU25D/LOD 的 `Objects.type` 是例外：legacy 仍走既有 NN/raw detector 表，v2
则直接走 EM v2 `ObjectSubType` 表。NN 的 FUOD/FU25D/LOD 固定来源颜色不受版本影响。

`SensorFrameMessage` 为增量对象建立按 source 分层的缓存。缓存值除 `object` 和 `lastSeenNs`
外还保存接收该对象时的 taxonomy context；渲染缓存对象时必须使用对象自身 context，不能读取
最新 message 的版本。这样旧对象与 v2 新对象在同一 TTL 内共存时仍能显示各自正确语义。

当前已确认 topic 对照见 [README.md](README.md#分类版本与-topic-对照)。`/perception/em/occ_polygons`
的 `OccObstacles` 保持原逻辑，`/perception/em/inner/occ_polygons` 和
`/perception/nn/vocc_polygons` 的 `OccPolygons` 没有分类字段，均不接入 taxonomy。

## 业务消息时间戳

消息反序列化完成后，播放器统一检查 `common_header.timestamp_sec`；标定消息则兼容
`header.timestamp_sec`。有效的浮点秒数会转换为 `{ sec, nsec }`，覆盖对应消息头的
`stamp`；如果消息没有顶层 `header`，则补充一个包含该 `stamp` 的标准消息头，并把覆盖前
的值保存为 `originstamp`。这样后续 converter、Marker、LocationFix、PoseInFrame、缓存和
TF 查询都读取同一个业务时间，不需要在各 converter 内重复判断业务字段。业务测量时间只写入
消息头；`MessageEvent.receiveTime` 继续使用数据源自身的播放时间，用于消息排序和 stale
判断。Foxglove WebSocket 的原始传输时间另保留在 `MessageEvent.publishTime` 中。

Foxglove WebSocket 播放器以定位消息的业务时间作为全局播放时钟。定位时间相对上一帧大幅
回退时，将其视为 bridge 重新播包，递增 `lastSeekTime` 并清空待处理消息。3D Renderer
因此会执行标准 seek/reset，重新建立 TF 和 EgoModel，而不会继续沿用上一轮播放的车体位置。
普通感知 topic 的业务时间只用于自身 `header.stamp`，不覆盖 `receiveTime`、不驱动全局
时钟，避免不同 topic 的延迟或传感器时间差触发 stale 显隐。小于 1 秒的定位时间回退视为
轻微乱序，不触发 seek。

没有业务时间字段的标准 ROS 消息（例如 TFMessage、原生 PointCloud2）保持其原始
`header.stamp`。雷达点云 converter 只读取已经归一化的源消息头；如果源消息没有可用时间，
才使用播放器的 `event.receiveTime` 作为最终输出时间。

## 坐标系约定

感知、车道、规划、控制、V2V、雷达目标和挂车检测等业务消息的几何数据均已在
`vehicle` 坐标系中，因此对应 converter 输出的所有 `MarkerArray.header.frame_id`
固定为 `vehicle`，不再沿用消息头或嵌套传感器信息中的帧名。这样可以避免把已经是
车体坐标的数据再次送入传感器 TF 链路。

`foxglove.EgoVehicles` 对挂车采用兼容性的或逻辑：`/hmi/vehicle_config.towing === 1`
或 TrailerDetection 的 `valid === true` 且仍在 TTL 内，任一条件成立就生成挂车模型。
HMI 的 `vehicle_length` 用于计算挂车长度；TrailerDetection 的 `angle` 仅用于挂车姿态。
这样既支持当前 HMI 配置，也兼容没有 HMI 配置或历史录包中仅有 TrailerDetection 的情况。

原生 ROS/Foxglove 消息（例如通用 `MarkerArray`、`Pose`、`LaserScan`、`PointCloud2`、
`OccupancyGrid` 和 `SceneUpdate`）仍按消息自身的 `frame_id` 走通用 TF；只有业务
converter 生成的 MarkerArray 采用上述固定约定。相机标定和图像仍保留相机帧，依赖
真实的 `vehicle → camera` 外参进行投影。

## 当前输出模型

当前实现不再直接生成 `foxglove.SceneUpdate entity`，而是统一输出 `visualization_msgs.msg.MarkerArray`，通过 `ns` 细分子元素显隐：

- `box` / `edge`: 目标包围盒
- `heading`: Dreamview 风格白色朝向箭头（从车头前方出发）
- `velocity`: 速度矢量（从车头前方出发，z 偏上；颜色复用 planning.traj 蓝→红渐变，长度随速度增大）
- `accel`: 加速度矢量（从车头前方出发，z 偏下）
- `prediction`: 障碍物预测轨迹仅保留最高概率一条，颜色复用 planning.traj 的速度渐变，线宽 `0.6`、alpha `0.6`；领航车调用同一 builder 时使用默认的 `0.85` / `1.0`
- `label`: 合并后的多行标签（ID + 距离/速度/类型 + 补充信息）
- `focus`: Dreamview 风格重点目标 footprint 高亮
- 其他调试元素：`polygon` / `trajectory` / `measurement`
- EmLanes 额外包含 `stop_line` / `stop_line_info` namespace：停线矮柱与 `STOP_LINE` 文本

`OccObstacles` 因 proto 只提供 `occ_points` 二维轮廓、速度和加速度，不具备 `EmObstacle` 的 3D box 尺寸字段，因此该消息走 footprint 可视化：

- `polygon_fill` + `polygon`: 先输出半透明填充，再叠闭合轮廓线，替代错误的圆点/球体降级展示
- polygon 颜色对齐 RViz：普通 `/perception/em/occ_polygons` 固定绿色，`/perception/em/occ_polygons_target` 固定红色；不使用 `type/sub_type` 给轮廓着色
- `heading`: 优先使用速度方向；静止时回退到最长轮廓边方向
- `velocity` / `accel`: 从 footprint 前向边缘发射，保持与 `EmObstacles` 一致的读图方式
- `label`: 显示 `#ID OCC`、距离/速度/子类型，以及 tracking time/footprint 尺寸/lane ids

`OccPolygons` 是另一条只读 `occ_polygons[].points` 的点集路径。`/perception/em/inner/occ_polygons`
使用橙色 `VOCC_POLYGON_COLOR`，图例通过 exact topic 规则映射为 `Inner OCC Polygon`；
`/perception/em/occ_polygons` 仍使用绿色 `OCC_POLYGON_COLOR`，不能使用同一条宽泛的
`occ_polygons` 图例规则。

## 目标字段过滤

3D 面板中，`perception_nn_msgs.msg.Objects` 和 `perception_nn_msgs.msg.NNOccMsg`
对应的 topic 会显示“目标过滤”控件。它提供通用的目标字段比较器，配置保存在
`topics.<topic>.objectFilter`，因此不同 NN 模型可以分别设置阈值：

```yaml
enabled: true
field: score
operator: ">"
value: 0.5
```

字段控件使用 3D 面板已有的 `messagepath` 选择器，例如
`/perception/nn/fuod.objects[:].score`。`nnObjectsConverter`
从 `event.topicConfig.objectFilter` 读取当前 topic 的规则，在生成 box、edge、heading、label
之前直接过滤原始对象数组，因此不会留下孤立 marker；普通 marker、车道线等不受影响。
字段选择器通过 `fixedTopicName` 限制在当前 topic 的消息树内，并显式允许多元素切片，
因此可使用 `[0]` 或 `[:]` 继续选择数组元素字段，不能跳转到其他 topic。

NN OCC 在体素写入实例缓冲前应用同一份 `objectFilter` 配置。Sparse payload 可按
`sparse.voxels[:].voxel_score`、`sparse.voxels[:].voxel_type`、`sparse.surface_type[:]`
或 `sparse.semantic_id[:]` 过滤；dense payload 可按 `dense.occ_prob[:]`、
`dense.occ_state[:]` 或 `dense.surface_type[:]` 过滤。过滤先于 `maxVoxels` 截断，
因此上限统计的是最终可见体素；字段不属于当前 payload 或数值无效时，该体素不显示。

## EM 已过滤目标显示

`Markers` 会在 `/perception/em/obstacles` 和 `/perception/em/prediction` 的 3D topic
设置节点中提供 `showDebugObstacles`，默认开启。开关关闭时显示全部目标；开启后只显示
`EmObstacle.is_debug_obstacle` 缺失或值为 `1` 的目标。`/perception/em/predictionleadervehicle`
不受该字段影响：

- 缺失字段或值为 `1` 的目标，在开关开启时显示；
- 字段存在且值为 `0`、`2` 或其他值的目标，在开关开启时隐藏；
- 开关关闭时不检查字段值，所有目标都显示。

该开关和 NN 的 `objectFilter` 一样，只由 `Markers.settingsNodes()` 暴露，并由
`Markers.handleSettingsAction()` 保存到 topic 配置；`emObstaclesConverter` 和
`predictionObstaclesConverter` 都读取 `event.topicConfig.showDebugObstacles`，在生成 marker 前过滤目标。配置变化时面板适配器
会强制重新转换当前消息；因此暂停播放时切换开关也会立即刷新，不需要给 marker 增加私有
元数据或在 `Markers` 中缓存并重放 marker array。

## Safety-related AEB Marker

`AebTargets` 是独立 `SceneExtension`，以 schema 订阅精确的 `/perception/em/safety_related_obstacles` 与 `/perception/em/obstacles`，缓存二者并在 `startFrame()` 统一发布 `safety_aeb_targets` MarkerArray。这消除了同 schema converter 竞争，也保证同一渲染帧内 safety ID 和普通 EM 几何完成关联。清理 renderables 时会清空缓存，避免 seek 或数据源切换后遗留旧目标；普通 EM 配置变化会请求重新发布。

extension 只读取 safety `em_obstacle[1]`、`[3]`、`[5]` 的正 ID，不读取 `platoon_veh_order`。每个 ID 必须匹配普通 EM 障碍物；空 protobuf 占位、未匹配 ID 和无效几何都只得到 `DELETEALL`，不会在原点显示。文字坐标来自普通 EM 的 `position`、`theta`、`length` 和 `height`：尾部为 `position - heading * (length / 2 + 0.4m)`，z 为 `position.z + height + 0.6m`。红色 `AEB-T` 前景使用白底 alpha 0.92，八个黑色 2px 屏幕偏移副本组成描边；render order 分别为 `2001` 和 `2000`。

普通 EM 的 `shouldShowDebugObstacle` 已导出并被 extension 复用。因此仅当 `/perception/em/obstacles` 的 `showDebugObstacles` 为 `true` 时，`is_debug_obstacle` 存在且不等于 `1` 的匹配目标会同时从普通 EM 和 AEB-T 隐藏；其余配置保持全量显示。

`autodrive-layouts.json` 在 Drive 与 Perception 隐藏原始 safety topic，默认显示 `safety_aeb_targets.aeb`；默认布局版本与 `MAX_SUPPORTED_LAYOUT_VERSION` 同步为 `61`。`legendTopicMap` 精确匹配合成 topic，归类为“安全告警”、标题为 `AEB-T 安全目标`，避免原始 safety topic 在折叠图例中被误解为 AEB 层。

## EM 与领航车的重复显示消除

`emObstaclesConverter` 与 RViz bridge 保持一致：先使用 `/psc/state_output` 的
`self_state.vehicle_pos` 计算领航车 ID（`99990 + vehicle_pos - 1`），再从
`/perception/em/predictionleadervehicle` 选择对应的 `PredictionLeadVehicle`。当普通
`/perception/em/obstacles` 到达时，不使用 `follow_platoon_front` 或障碍物 ID，而是逐个比较
`EmObstacle.position` 与选中预测领航车的 `perception_obstacle.position`；x、y 两个轴的绝对误差
都小于 `0.2m` 的目标从普通 EM 图层跳过，交由领航车图层绘制。这样可以避免同一目标同时显示普通
EM 框和领航车专用框，并兼容字段缺失或 proto 解码形式变化的情况。

## NN OCC

`perception_nn_msgs/NNOccMsg` 不转换为 `nav_msgs/OccupancyGrid`，而是由 `NNOccupancy` 直接订阅并渲染实例化 voxel cube：

- sparse payload 使用 `vx/vy/vz` 和 `voxel_size_m/origin_*` 计算 voxel 中心，忽略消息 `frame_id` 并固定使用车身坐标系 `vehicle`；
- dense payload 使用 `nx/ny/nz`、`layout` 和 `dense.occ_state` 扫描网格；
- voxel 尺寸优先使用范围除以网格维度（`(max - min) / n`），仅在范围或维度缺失时回退 `voxel_size_m`；
- 着色优先使用 `semantic_id` 或 `surface_type`，再回退到 payload 对应的 state/type；sparse 遵循 `OccSparseVoxel.VoxelType`，缺少 type 或 type=0 的固定槽位直接跳过，ground/type=1 默认隐藏，occupied/type=2 默认绘制，后续 type 使用可扩展色带；
- dense 的 free/unknown 通过图层设置开关控制，sparse 的 ground/occupied 不受 free 开关影响；
- sparse type 首次出现时动态加入 topic 设置，ground/type1 默认关闭，occupied/type2 和新 type 默认开启，用户可以单独切换某个 type；
- OCC 的透明实例 mesh 保留深度写入并关闭 voxel 阴影，避免大量相邻 cube 因透明绘制顺序导致视角相关的覆盖和黑面；
- sparse payload 会剔除同类型六邻居齐全的内部 voxel，只保留可见边界，减少重复 cube 的 GPU 绘制；
- `maxVoxels` 限制单帧实例数，默认 `200000`、最大 `320000`，避免完整 dense 网格阻塞渲染线程；实例 buffer 仍按实际数量动态扩容，不会启动时预分配最大容量；
- 当前仅接受 `COMPRESSION_NONE`。RLE、LZ4、ZSTD、BITPACK 需要上游补充压缩后的长度和字段编码约定后再实现。
- 图例对 `/perception/nn/occ` 使用精确 topic 规则，展示 NN OCC 体素的 state/type，以及消息提供时优先级更高的 `surface_type` 和 `semantic_id` 颜色；不能复用普通 OCC 障碍物的速度箭头、目标标签和障碍物类型图例。
- NN OCC 的图例颜色与 `NNOccupancy.ts` 共用 `messageConverters/colors.ts` 中的 `NN_OCC_COLORS`，score 造成的亮度变化不在图例中展开。

## 几何构造要点

```typescript
makeCube("box", ...)
makeBoxEdges("edge", ...)
makeArrow("heading", ...)
makeArrow("velocity", ...)
makeLineStrip("prediction", ...)
makeText("label", ...)
```

### 各几何类型参数

**Cube（3D bbox）**：

```typescript
{
  pose: { position: { x, y, z }, orientation: { x: 0, y: 0, z: sin(theta/2), w: cos(theta/2) } },
  size: { x: length, y: width, z: height },
  color: { r, g, b, a }
}
```

**Arrow（速度矢量）**：

```typescript
{
  pose: { position: { x, y, z }, orientation: quat },
  shaft_length, shaft_diameter, head_length, head_diameter,
  color: { r, g, b, a }
}
```

**Line（轮廓 / 轨迹 / 车道线）**：

```typescript
{
  type: 0, // LINE_STRIP
  pose: { position: { 0,0,0 }, orientation: identity },
  thickness: 0.08,
  points: [{ x, y, z }, ...],
  color: { r, g, b, a },
  colors: [], indices: []
}
```

converter 通过 `makeWideLineStrip()`（内部设置标准 Marker 字段
`mesh_resource="dviz://line/ribbon"`）显式选择 `SmoothPolyline`；planning path 和各类轨迹
使用宽度线，其余轮廓、车道和边界默认使用原生 `THREE.Line`。原生线以 WebGL 常见的 1px
宽度换取更低的 CPU 几何构建成本。仅障碍物预测轨迹使用 `alpha=0.6` 和 `width=0.6`；
自车规划轨迹使用原有的 `alpha=0.5` 和 `width=1.3`，领航车预测轨迹使用原有的
`alpha=1` 和 `width=0.85`。其他关键 `LINE_STRIP`、`LINE_LIST`
仍保持较高透明度，避免深色主题下参照线经过 alpha 混合后不可见；面填充、
体素和文本仍由各自的透明度配置控制。
预测障碍物与领航车的轨迹统一使用 `ns="prediction_trajectory"`。

**Sphere（测量点）**：

```typescript
{
  pose: { position: { x, y, z }, orientation: identity },
  size: { x: 0.12, y: 0.12, z: 0.12 },
  color: { r, g, b, a }
}
```

**Text（Label）**：

```typescript
{
  pose: { position: { x, y, z }, orientation: identity },
  billboard: true,  // 始终面向相机
  font_size: 10,     // 固定屏幕像素字号
  scale_invariant: true,
  color: { r, g, b, a },
  text: "..."
}
```

## 标签与箭头布局

### 合并标签

每个障碍物只输出一个 `label` ns 的多行标签，不再分主/次：

```
#123 HOST
23.4m 12.5m/s CAR
0.18 4.8x2.0x1.7 1024,1025
```

实现方式：

- `pushDreamviewLabel(...)` 输出完整多行标签
- 字号: 障碍物主标签 / 传感器标签 / 车道标签统一 `10px`
- 大小分级: 最长边 `≥4m` 或底面面积 `≥6m²` 的大目标，label 放在 bbox 顶部上方（`z + height + 0.7`）；其余小目标放在 bbox 中部高度（`z + height × 0.5`）的屏幕右侧
- 屏幕锚点: 小目标设置 `label_screen_right`，renderer 沿当前相机右方向偏移 `15px` 并以文本左边缘锚定，避免文字覆盖目标；大目标使用居中锚点
- 全局覆盖: 3D 面板 Scene 设置中的 `labelScaleMode`（"标签大小模式"）三态开关：`auto`（默认）沿用各标签自身的 `scale_invariant`；`screen` 所有 marker 文本强制屏幕固定；`world` 所有 marker 文本（含障碍物/车道线等原本屏幕固定的标签）强制随相机缩放。`RenderableTextViewFacing.startFrame` 每帧检测模式变化实时生效（`SceneSettings` 切换时额外 `queueAnimationFrame`，静止场景也立即重绘）。覆盖模式下可配置统一字号：`labelScreenFontSize`（px，默认 16）/ `labelWorldFontSize`（m，默认 2），配置后应用到该模式下所有标签；未配置时原生标签保留自身字号、被强制转换的标签用默认值。`scale.z` 单位随模式被 shader 重新解释（世界=米，屏幕=像素），因此强制转换必须走上述字号回退，不能直接沿用 `scale.z`

### 箭头从车头前方出发

朝向、速度、加速度箭头均从包围盒前向面（沿 heading 方向）出发，而非盒中心或顶部：

```
    label     (z + height + 0.7)
    velocity  (z + height * 0.7)  ← 车头前面，偏上
    heading   (z + height * 0.5)  ← 车头前面，正中
    accel     (z + height * 0.3)  ← 车头前面，偏下
┌─────────────────┐
│      BOX        │  (z ~ z+height)
└─────────────────┘
      ↑ 车头方向 (theta)
```

`pushHeadingArrow` 接受 `boxLength` 参数，计算前向面位置：

```typescript
const frontOffset = boxLength * 0.5;
const fx = x + Math.cos(yaw) * frontOffset;
const fy = y + Math.sin(yaw) * frontOffset;
const fz = z + height * 0.5;
```

速度和加速度箭头同样从前向面出发，z 轴偏移避免重叠。速度箭头另外复用 `speedToTrajectoryColor()`，按绝对速度 `0-35m/s` 映射到蓝→红色带，并把箭头长度放宽到 `0.8-6m` 区间；当前为了提升远距离可辨性，速度箭头的 shaft/head diameter 提高到 `0.24 / 0.5`，相当于旧配置的 2 倍粗细。

## 重点目标高亮

重点目标除了 bbox 和主标签，还会额外输出 `focus` 轮廓层：

- `PredictionLeadVehicles`: 金色高亮，主标签前缀改为 `LEAD#`

实现方式：

- `buildFootprintPoints(...)` 基于 length/width/yaw 生成旋转 footprint
- `pushFocusFootprint(...)` 通过 `makeLineLoop("focus", ...)` 生成独立高亮层
- `focus` footprint 会在原始 bbox 外扩一圈，避免和 `edge` 重叠

## Fusion OCC 专用渲染（`/perception/nn/fusion_occ`）

`sensorFrameMessageConverter` 入口先做精确 topic 分派（`isFusionOccTopic`，
内部经 `normalizeAbsoluteTopicName` 标准化），命中即调用
`renderFusionOccObjects` 并直接返回，**不执行任何 inner 缓存更新**。
字段约定与降级规则详见
[messages/SensorFrameMessage.md](messages/SensorFrameMessage.md) 的 Fusion OCC 一节。

关键实现约定：

- marker 数组以该 topic 的 topic 级 `DELETEALL` 开头（`makeDeleteAll`），随后输出
  当前帧 `objects` 的完整 marker；因此 marker id 直接用数组下标。
- `finiteVec3` 对 center/velocity/polygon 点做"任一分量非有限则整体缺失"的守卫，
  从源头杜绝 NaN 进入 marker。
- 速度箭头只取 `velocity.x/y`；长度 `clamp(speed×0.45, 0.35, 4)` m，
  `speed < 0.1` m/s 不绘制（零长度箭头在 three.js 中不可见且浪费 draw call）。
- 标签锚点 `center ?? polygon[0]`，二者皆缺则该目标完全跳过。
- 图例对该精确 topic 显示为 `Fusion OCC`，展开后分别对应高亮蓝色占用多边形、橙色速度箭头和亮黄色 ID 标签；
  颜色与 converter 共用 `colors.ts` 常量。
- 模块级 SensorFrame 缓存（`latestSensorFrameLayersByTopic`、
  `latestSensorFrameMarkerIdentitiesByTopic`、`latestRadarSlotsByTopic`）的 key 都是
  `event.topic`，fusion_occ 与 inner topics 天然不同 key；加上入口提前 return，
  双向（更新/删除/TTL）均不会串扰。

## 帧间实体清理

使用 `_prevIds[]` 数组追踪上一帧所有实体 ID，每帧开头删除：

```typescript
let _prevIds: string[] = [];  // 模块级变量

converter(msg, event) {
  const deletions = _prevIds.map(id => ({ id }));
  _prevIds = [];

  // 创建实体时记录 ID
  const entityId = `entity_${idx++}`;
  _prevIds.push(entityId);
  entities.push(makeEntity(..., entityId, ...));

  return { deletions, entities };
}
```

## 车道线实虚线实现 (LINE_STRIP + LineDashedMaterial)

需要虚线的车道线继续走 `LINE_STRIP`，并复用 `scale.y/scale.z` 传递
dashLength / gapLength；EM 中心线按 RViz 约定改为低透明度实线。非轨迹线由
`RenderableLineStrip` 下发给 `THREE.LineDashedMaterial` 并计算 line distance；
EmLanes 仍保留 overlay 置顶和关闭深度测试的策略。

```typescript
function makeDashedLineStrip(points, color, thickness = 0.08) {
  return {
    type: 4, // LINE_STRIP
    scale: { x: thickness, y: 1.2, z: 0.8 }, // dashLength / gapLength
    points,
    color,
  };
}
```

## CubicCurve 曲线采样

多项式轨迹曲线采样为离散点：

```typescript
function sampleCubicCurve(curve, numSamples = 20) {
  const { c0, c1, c2, c3, start, end } = curve;
  const points = [];
  const step = (end - start) / (numSamples - 1);

  for (let i = 0; i < numSamples; i++) {
    const s = start + i * step;
    const d = c0 + c1 * s + c2 * s * s + c3 * s * s * s; // x=s, y=d
    points.push({ x: s, y: d, z: 0 });
  }
  return points;
}
```

## 已知坑

1. **position 是底面中心**：渲染 cube 时 z 需 +height/2，否则一半在地下
2. **Label z 位置**：z 是底面中心，cube 顶部在 z+height，label 应放 z+height+0.6
3. **坐标系**：数据来自车身坐标系 (frame_id="vehicle")，3D Panel 依赖 TF 树转换
4. **trajectory_points**：proto 定义为 optional Point3D（单点），但实际数据可能是 repeated，需 fallback 处理
5. **速度箭头 orientation**：需要从 vx,vy 计算 velocity heading（atan2），然后用 yawToQuat
6. **LINE_LOOP**：多边形轮廓使用 type=1，自动闭合首尾点
7. **枚举嵌套提取**：proto 反序列化后枚举可能是 `{ type: 3 }` 或直接 `3`，需 `extractEnumValue()` 兼容

## 后续维护

- 新增消息按同一模式添加：枚举解析 + 几何层 + Label 层
- converter 通过 builtinConverters.ts 注册
- 修改样式时统一检查 `pushDreamviewLabel()` / `pushFocusFootprint()` / `pushVelocityArrowFromFront()` 和 heading/prediction 语义一致性
- 当前业务要求预测轨迹直接复用 planning.traj 的速度分色，因此仅保留最高概率单条轨迹，并按每个 trajectory point 的 `v` 做蓝→红渐变；若后续恢复多候选轨迹，需要重新设计显隐和区分方式

## Topic 感知差异化

同一 schema 不同 topic 通过 `event.topic` 判断，输出不同颜色和标签前缀，方便对比调试：

### 障碍物类

| Topic 关键词                                           | 颜色覆盖                                                                       | 透明度                                                                             | 标签前缀                                                                                                                                                                                                                                         | 备注                                                                                                                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `safety_related`                                       | safety 下标 `1`、`3`、`5` 的 ID 关联普通 EM；`AEB-T` 绘制在普通目标尾部        | 默认显示 `safety_aeb_targets.aeb`，原始 safety 隐藏                                | `⚠`                                                                                                                                                                                                                                             | AEB 与普通 EM 共用 `showDebugObstacles` 过滤；原始 namespace 可手动打开                                                                                     |
| `inner`                                                | 按 `sensor_id/frame_id` 分为 lidar/radar/lod/fuod 四种渲染                     | lidar=bbox 按 type，radar=sphere+粗速度箭头固定金黄，LOD/FUOD=通用 bbox 固定来源色 | 同 topic 最近帧合并显示；Radar 按 sensor_input 做最近邻槽位复用，短时缺失仅隐藏，箭头恒定绘制；源间时间偏置不触发跨 source 删除，非 Radar 300ms、Radar 500ms 无更新才回收；其他来源按 track/id 更新；namespace 为来源/box、来源/edge、来源/label | SensorFrameMessage schema                                                                                                                                   |
| `fusion_occ`（精确 topic `/perception/nn/fusion_occ`） | polygon 高亮蓝 (0,0.64,1,1)，速度箭头橙 (1,0.35,0,1)，ID 标签亮黄 (1,0.84,0,1) | 1.0                                                                                | `#track_id`（回退 `id` → 下标）                                                                                                                                                                                                                  | 只读 `objects`；每帧 topic 级 DELETEALL 全量刷新，无缓存/TTL；namespace 为 `fusion_occ/{polygon,velocity,label}`；入口分派先于 inner 缓存更新，双向删除隔离 | SensorFrameMessage schema |
| `fuod`                                                 | 紫色 (0.7, 0.3, 1.0)                                                           | 默认                                                                               | `[FUOD]`                                                                                                                                                                                                                                         | nn/Objects schema                                                                                                                                           |
| `lod`                                                  | 青色 (0.2, 0.9, 0.9)                                                           | 默认                                                                               | `[LOD]`                                                                                                                                                                                                                                          | nn/Objects schema                                                                                                                                           |
| 默认                                                   | 白色 / 语义色                                                                  | 默认                                                                               | `#`                                                                                                                                                                                                                                              | —                                                                                                                                                           |

### 车道线类

| Topic 关键词 | 颜色覆盖                  | 标签前缀 | 备注                                      |
| ------------ | ------------------------- | -------- | ----------------------------------------- |
| `vld`        | 白/黄，`CURB_LINE` 为蓝色 | `[VLD]`  | points 与 line_curve 两套 namespace       |
| `avm_edge`   | 普通线品红色，路沿蓝色    | `[AVM]`  | 仅绘制 `line3d.points`，复用 VLD 线型规则 |
| 默认         | 按 line color 字段        | —        | —                                         |

### 实现要点

- 通过 `event.topic` 的完整路径段判断 VLD/AVM 来源，避免普通子串误匹配
- `isSafety` 覆盖 `colorForSubType()` 结果
- `isInner` 只降低 box/edge 透明度，箭头和标签保持不透明
- `sensorFrame` 的 `detected_objects` / `tracked_objects` / `objects` 打 `_src` 标记区分数组来源；样式判断优先使用顶层 `sensor_id`，回退 `frame.sensor_info.frame_id`，识别 lidar/radar/lod/fuod，未知值保留 generic 回退，输出坐标仍固定为 `vehicle`
- VLD/AVM 路沿和 AVM 普通线固定色覆盖 `nnLaneRenderColor()` 结果

### VLD 车道线渲染源切换

`perception_nn_msgs.msg.LaneLines` 的 VLD topic 输出两套可独立控制的 namespace：

- `ns="pointsLine"`：使用原始 `line3d.points`
- `ns="curveline"`：使用 `line_curve` 按 24 个采样点生成

两个 namespace 会出现在 3D topic 的控制项中，可分别开关；通用 `Markers`/`TopicMarkers` 不需要感知 VLD 业务逻辑。

VLD 线型和颜色按 `LaneLine.msg` 关联消息定义处理：

- `LaneLineType`：`1/3/7` 使用实线，其中 `9 CURB_LINE` 使用蓝色加粗实线；`2/4/8` 使用虚线；`5/6` 为混合左右线型，当前保守使用实线，避免把整条单线误画成虚线。
- `LaneLineColor`：`0 UNKNOWN` 灰色、`1 WHITE` 白色、`2 YELLOW` 黄色。
- VLD topic 通过完整路径段匹配（`/vld`），不会因为其他 topic 名称包含普通字符串而进入 VLD 分支。

### AVM 近场车道线

`/perception/nn/avm_edge` 使用同一个 `perception_nn_msgs.msg.LaneLines` converter，但只输出
`ns="pointsLine"`，数据严格来自 `lanelines[].line3d[].points`，不采样或绘制
`line_curve`。AVM 复用 VLD 的宽度缩放和 `LaneLineType` 实/虚线规则；普通线固定使用
品红色，`CURB_LINE` 使用蓝色，并在可见 Label 前添加 `[AVM]`，从几何颜色和文字两层与 VLD 区分。AVM topic
同样通过完整 `/avm_edge` 路径段匹配。
