# SensorFrameMessage

> 来源: `perception_em_msgs.msg.SensorFrameMessage`
> Proto: `proto/interface_msgs/perception_em_msgs/proto/SensorFrameMessage.proto`, `SensorFrame.proto`, `ObjectMessage.proto`

## Proto 字段完整定义

```
SensorFrameMessage
├── header, common_header
├── sensor_id: string
├── timestamp: double, timestamp_nanosecond: fixed64
├── seq_num: fixed32
├── ego_car_velocity: Vector3D
├── frame: SensorFrame
│   ├── sensor_info: SensorInfo { name, type, orientation, frame_id }
│   ├── timestamp: double
│   ├── detected_objects: ObjectMessage[]
│   ├── tracked_objects: ObjectMessage[]
│   ├── objects: ObjectMessage[]
│   └── sensor2world_pose: double[16]   # 4x4 矩阵
└── process_stage: ProcessStage
```

### ObjectMessage 详细字段

```
ObjectMessage
├── sensor_input: string              # 传感器来源标识
├── id: fixed32                       # 目标 ID
├── polygon: Point3D[]                # 3D 角点 (多边形轮廓)
├── direction: Vector3D               # 朝向矢量
├── theta: double                     # 朝向角
├── theta_variance: double
├── center: Vector3D                  # 中心点位置
├── center_uncertainty: double[9]
├── size: Vector3D                    # 长宽高 (l,w,h)
├── size_variance: Vector3D
├── anchor_point: Vector3D            # 底面锚点
├── type: ObjectType { type: uint32 } # 类型枚举
├── type_probs: double[]
├── sub_type: ObjectSubType
├── confidence: double                # 置信度 (0~1)
├── existence_prob: double
├── track_id: sfixed32                # 跟踪 ID
├── velocity: Vector3D                # 速度
├── velocity_uncertainty: double[9]
├── velocity_converged: bool
├── acceleration: Vector3D            # 加速度
├── tracking_time: double
├── motion_state: MotionState
├── car_light: CarLight
├── road_state: RoadState
├── object_tags: ObjectTags
├── shadow_region: PolygonDType
├── dist_by_time_to_collision: double
├── time_to_collision: double
├── located_in_lane_type: LocatedInLaneType
├── lane_id: uint32
├── lidar_supplement: LidarObjectSupplement
├── radar_supplement: RadarObjectSupplement
└── camera_supplement: CameraObjectSupplement
```

## 展示策略

> 展示风格对齐 RViz `/debug_tool/perception/viz/object`（白色低透明 bbox），参考 [../visualconfig/perception-prediction-visualization.md](../visualconfig/perception-prediction-visualization.md)

### 几何层

| 元素               | 字段                  | 渲染方式                         | 颜色               | 透明度层次 |
| ------------------ | --------------------- | -------------------------------- | ------------------ | ---------- |
| **LiDAR 3D bbox**  | center + size + theta | cube + edge                      | 按 type 语义色     | 0.1 / 0.7  |
| **LOD/FUOD bbox**  | center + size + theta | cube + edge                      | 按来源固定色       | 0.1 / 0.7  |
| **Radar 点目标**   | center                | 单个批量 sphere list             | 金黄 (1,0.78,0.16) | 1.0        |
| **Radar 速度箭头** | velocity              | 粗箭头，长度≈speed\*0.45, max=4m | 金黄 (1,0.78,0.16) | 1.0        |

### 图例与颜色语义

- LiDAR：box/edge 使用 `type/sub_type` 语义色。
- LOD：统一使用固定青色（`NN_COLORS.LOD`），不按目标 `type` 改色。
- FUOD/FOND：统一使用固定橄榄色（`NN_COLORS.FUOD`），不按目标 `type` 改色。
- Radar：点、速度箭头使用固定金黄色；速度只影响箭头渐变色与长度，不改变点的来源色。

inner topic 的图例按上述来源分别展示，不再套用 EM 障碍物的类型色图例。

### 来源判定

- 3D 几何统一输出到 `vehicle` 坐标系，Marker 的 `header.frame_id` 不参与来源判断
- 优先用消息顶层 `sensor_id`
- 若缺失，则回退到 `frame.sensor_info.frame_id`
- 两者都缺失时回退到固定值 `lidar`
- `sensor_id/frame_id` 包含 `lidar` → 按 LiDAR 样式渲染
- `sensor_id/frame_id` 包含 `radar` → 按 Radar 样式渲染
- `sensor_id/frame_id` 包含 `lod` → 按 LOD 通用目标样式渲染，使用固定 LOD 色
- `sensor_id/frame_id` 包含 `fuod/fond/foud` → 按 FUOD 通用目标样式渲染，使用固定 FUOD 色
- 其他值 → 保留通用目标样式作为兼容回退

`/perception/em/inner/obstacles` 的四类来源统一使用嵌套 namespace：
`lidar/{box,edge,label}`、`radar/{box,edge,label}`、`lod/{box,edge,label}`、
`fuod/{box,edge,label}`。通用目标的 heading、velocity 和 polygon 归入对应来源的
`edge` 子类，避免产生额外的 namespace。

同一来源的 `edge` 子类中可能同时包含边框、heading、velocity 和 polygon。它们必须使用
不同的 marker ID；namespace 合并不能复用同一个 ID，否则 `TopicMarkers` 会按 marker type
替换已有对象，导致画面闪烁。

### Fusion OCC 专用分支（`/perception/nn/fusion_occ`）

该 topic 与 inner obstacles 共用 `SensorFrameMessage` schema，但语义是**融合占用跟踪**：
上游把融合跟踪结果写入 `frame.objects`，几何以 `polygon`（3D 角点）、`center`、
`velocity` 和 `track_id` 表达。converter 在入口按标准化后的精确 topic
（`normalizeAbsoluteTopicName`，容忍多余前导斜杠）分派到专用渲染函数，**先于任何
SensorFrame 缓存更新返回**，因此不会进入 inner 的多来源缓存、marker identity map、
Radar 槽位或 TTL 回收路径，反之 inner 的删除也不会触碰 Fusion OCC markers。

| 元素         | 数据来源                     | 渲染方式                                   | namespace             |
| ------------ | ---------------------------- | ------------------------------------------ | --------------------- |
| polygon 轮廓 | `polygon[]`（≥3 有效点）     | LINE_STRIP 闭合线环，保留原始 z            | `fusion_occ/polygon`  |
| 速度箭头     | `center` + `velocity.x/y`    | ARROW，长度 = clamp(speed×0.45, 0.35, 4) m | `fusion_occ/velocity` |
| ID 标签      | `track_id` → `id` → 数组下标 | TEXT_VIEW_FACING `#<id>`，12px 屏幕固定    | `fusion_occ/label`    |

行为要点：

- **每帧全量刷新**：marker 输出以该 topic 的 topic 级 `DELETEALL` 开头，再输出当前帧
  `objects` 的完整 marker 集；无跨帧缓存、无 TTL。
- **只消费 `objects`**：同一消息中的 `detected_objects` / `tracked_objects` 被忽略。
- **安全降级**：center/velocity/polygon 任一分量非有限时该字段整体视为缺失；
  polygon 恰好两点按折线（宽 0.3）绘制、不足两点跳过；二维速度低于 0.1 m/s 不画箭头；
  center 缺失时标签锚点回退 polygon 首点，全部缺失则该目标无输出。任何情况下不产生
  NaN、零长度箭头或无效闭合线。
- **Marker ID**：使用数组下标 `idx`；因为每帧 DELETEALL 全量刷新，无需稳定身份哈希。
- **颜色**：polygon 高亮蓝色 (0,0.64,1,1)、箭头橙色 (1,0.35,0,1)、
  ID 标签亮黄色 (1,0.84,0,1)，与暗色主题和 3D 图例保持一致；
  三种颜色均复用 `colors.ts` 中的 Fusion OCC 专用常量。
- **`sensor_id` 不参与**：该分支不做来源判定，`sensor_id`/`frame.sensor_info.frame_id`
  仅在 inner 路径使用。

### 多源并显与增量更新

同一 topic（例如 `/perception/em/inner/obstacles`）下，LiDAR、Radar、LOD 和 FUOD 的消息会按来源分别缓存最近一帧，再在每次更新时合并输出：

- LiDAR 有、Radar 也有 → 两者同时显示
- 两者消息交替到达 → 不再互相覆盖
- 仅某一源有最新帧 → 只显示该源
- 非 Radar 来源更新时使用短 TTL 清理长期未出现的目标；Radar 按来源分组做最近邻槽位匹配，短时缺失只隐藏槽位

转换结果不再在每条消息开头发送 topic 级 `DELETEALL`。LiDAR、LOD、FUOD 和通用来源仍以
稳定目标身份（优先 `track_id`，缺失时回退 `id`）生成 Marker ID，并使用短 TTL 容忍目标
偶发丢帧。

Radar 不依赖抖动频繁的业务目标 ID：所有点由固定 ID 的单个 `SPHERE_LIST` 批量更新，
速度箭头和 Label 使用按 `sensor_input` 分组的固定渲染槽位。新帧通过中心点最近邻匹配
复用已有槽位；短暂缺失的槽位保留并隐藏，重新出现时继续复用。箭头始终保留，长度为
`max(speed*0.45, 0.35m)`，仅通过透明占位隐藏空槽位。Marker header 保留各来源的有效业务时间；source 的保活、TTL 和删除则一律按共同的播放时间轴 `receiveTime`。因此源间允许任意业务时间偏置，短时
没有某个 source 的消息时保留其 Marker 身份，不因另一 source 的业务时间戳发送全量
DELETE；非 Radar source 连续超过 300ms、Radar 连续超过 500ms **未在播放轴到达**后才回收。Marker 状态和删除集合按 source 隔离，
LOD/LiDAR 消息不会重放或删除仍有效的 Radar Renderable。

3D 设置树会将 namespace 展示为四个来源大类，每个来源下提供 `box`、`edge`、`label`
三个显隐开关；切换来源大类会同步切换其三个子类。

### Label 层 (两列面板)

```
LiDAR:
track:123 type:VEHICLE
pos:12.3,1.5,0.7 vx:3.20 vy:-0.15
yaw:0.18 size:4.8,2.0,1.7

Radar:
id:42
vx:4.18 vy:0.06
```

- LiDAR label：`position vx vy trackid yaw size type`
- Radar label：`vx vy id`
- detected / tracked / objects 三者仍会合并后统一渲染
- 标签字号：固定屏幕 `12px`，避免缩远后比 EmObstacle 明显偏小

### 设计决策表

| 决策项     | 选择                                                                                      | 理由                                                                         |
| ---------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 来源判断   | 基于顶层 `sensor_id`，回退 `frame.sensor_info.frame_id`，最终回退 `lidar`                 | 对齐 RViz 的消息来源字段，同时兼容旧消息的 sensor_info.frame_id              |
| 输出坐标系 | Marker 固定使用 `vehicle`                                                                 | 消息几何数据已在车体坐标系                                                   |
| LiDAR 几何 | bbox + edge                                                                               | LiDAR 体积尺寸更可信                                                         |
| Radar 几何 | 小球 + 粗速度箭头                                                                         | Radar 尺寸/朝向不稳定，强调速度更合理                                        |
| 多源显示   | 按 topic 缓存后合并输出；Radar 按 sensor_input 最近邻槽位复用，其他来源按稳定目标 ID 更新 | 解决不同 source 交替覆盖、数组顺序变化和 Radar ID 抖动导致的 Renderable 重建 |
| Label 内容 | LiDAR 看空间与尺寸，Radar 看速度与 ID                                                     | 匹配两类传感器的信息可信度差异                                               |

### 已实现

- [x] `frame_id` 判定 lidar / radar 来源
- [x] LiDAR bbox + edge + 详细 label
- [x] Radar 小球 + 粗速度箭头 + 简化 label
- [x] 同一 topic 下多源并显；Radar 批量点与渲染槽位稳定复用

### 待增强

- [ ] 基于 `sensor_input` / supplement 做更细粒度来源区分
- [ ] Radar 目标的置信度或聚类状态可视化
- [ ] 相机来源的单独样式
- [ ] 传感器级显隐开关（lidar / radar / generic）

## 代码位置

`packages/suite-base/src/messageConverters/obstacleConverters.ts` → `sensorFrameMessageConverter`
