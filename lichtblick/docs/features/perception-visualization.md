# 感知数据 3D 可视化方案

> 当前状态：3D 视图仅渲染基本几何（线、框），缺少 label 标注。本文档梳理各感知消息的字段与展示策略。

---

## 目录

1. [perception_em_msgs/SensorFrameMessage](#1-sensorframemessage)
2. [perception_em_msgs/EmLanes](#2-emlanes)
3. [perception_em_msgs/EmObstacles](#3-emobstacles)
4. [perception_em_msgs/TrailerDetection](#4-trailerdetection)
5. [perception_em_msgs/PredictionObstacles](#5-predictionobstacles)
6. [perception_em_msgs/PredictionLeadVehicles](#6-predictionleadvehicles)
7. [perception_nn_msgs/Objects](#7-perception_nn_msgsobjects)
8. [perception_nn_msgs/LaneLines](#8-perception_nn_msgslanelines)

---

## 通用几何基元与字段对照

| 几何类型 | 渲染方式 | 对应的数据字段 |
|---------|---------|--------------|
| 3D 包围盒 (BBox) | 立方体线框 + 朝向箭头 | `position(x,y,z)` + `length/width/height` + `theta` |
| 多边形 (Polygon) | 闭合折线 | `polygon_point[]` / `polygon[]` → `Point3D(x,y,z)` |
| 轨迹线 (Trajectory) | 离散点连线 + 箭头 | `trajectory[]` → `PathPoint(x,y,z,theta)` |
| 车道线 (LaneLine) | 3D/2D 曲线 + 散点 | `points[]` → `Point3D(x,y,z)` + `line_curve` |
| 道路边界 (RoadBoundary) | 散点连线 | `Point3D(x,y,z)` |
| 3D 点 (Point) | 小球/十字 | `Point3D(x,y,z)` |
| 挂车铰接 | 点集 + 连线 | `head_pts[]` + `body_pts[]` |

---

## 1. SensorFrameMessage

**来源**: `perception_em_msgs.msg.SensorFrameMessage`

### 结构概览

```
SensorFrameMessage
├── header (std_msgs/Header)
├── common_header (common_msgs/Header)
├── sensor_id: string
├── timestamp: double
├── timestamp_nanosecond: fixed64
├── seq_num: fixed32
├── ego_car_velocity: Vector3D(x, y, z)
├── frame: SensorFrame
│   ├── sensor_info: SensorInfo
│   │   ├── name: string
│   │   ├── type: SensorType (enum)
│   │   ├── orientation: SensorOrientation (enum)
│   │   └── frame_id: string
│   ├── timestamp: double
│   ├── detected_objects: ObjectMessage[]
│   ├── tracked_objects: ObjectMessage[]
│   ├── objects: ObjectMessage[]
│   └── sensor2world_pose: double[]
└── process_stage: ProcessStage
```

### ObjectMessage 详细字段

| 字段 | 类型 | 几何 / Label |
|------|------|-------------|
| `sensor_input` | string | Label: 传感器来源标识 |
| `id` | fixed32 | **Label: 目标 ID** |
| `polygon` | Point3D[] | **几何: 多边形轮廓** |
| `direction` | Vector3D | **几何: 朝向箭头** |
| `theta` | double | 朝向角 (rad) |
| `center` | Vector3D | **几何: 中心点** |
| `center_uncertainty` | double[] | covariance 矩阵 |
| `size` | Vector3D | **几何: 长宽高 (l, w, h)** |
| `size_variance` | Vector3D | 尺寸方差 |
| `anchor_point` | Vector3D | 锚点 (底面中心) |
| `type` | ObjectType | **Label: 目标类型枚举** |
| `type_probs` | double[] | Label: 类型置信度分布 |
| `sub_type` | ObjectSubType | Label: 子类型 |
| `confidence` | double | **Label: 置信度** |
| `existence_prob` | double | Label: 存在概率 |
| `track_id` | sfixed32 | **Label: 跟踪 ID** |
| `velocity` | Vector3D | **Label: 速度 → 叠加为速度矢量箭头** |
| `velocity_converged` | bool | 速度是否收敛 |
| `acceleration` | Vector3D | Label: 加速度 |
| `heading_status` | HeadingStatus | 朝向状态 |

### 展示方案

| 几何层 | 说明 |
|--------|------|
| **3D 包围盒** | 由 `polygon` 底面 + `size.z` 高度绘制线框立方体 |
| **朝向** | `direction` 或 `theta` 绘制箭头 |
| **速度矢量** | `velocity` → 从 `center` 出发的箭头，长度 = 速度大小 |

| Label 层 | 内容 | 位置 |
|----------|------|------|
| 主标签 | `id={id}` 或 `track_id={track_id}` | 包围盒顶部 |
| 类型 | `type_name` (根据 ObjectType 枚举解析) | 包围盒上方 |
| 速度 | `{speed} m/s` | 包围盒侧面 |
| 置信度 | `conf={confidence}` | 类型后面 |

---

## 2. EmLanes

**来源**: `perception_em_msgs.msg.EmLanes`

### 结构概览

```
EmLanes
├── header
├── common_header
├── localize_state: LocalizeState
├── lane_mark: LaneMark[]
│   ├── id: sfixed32
│   ├── type: sfixed32 (虚实线等)
│   ├── color: uint32
│   ├── quality / quality_status: uint32
│   ├── curve_vehicle_coord: CubicCurve(c0,c1,c2,c3,start,end)
│   ├── pts_vehicle_coord: Point3D[]
│   ├── position: int32 (左/右)
│   ├── source_type: uint32
│   └── linetype_sections: LaneMarkingTypeSection[]
├── lane_info: LaneInfo[]
│   ├── lane_id: sfixed32
│   ├── leftline_id / rightline_id: sfixed32
│   ├── curve_center: CubicCurve
│   ├── pts_center: Point3D[]
│   ├── lane_type: sfixed32
│   ├── width: double
│   ├── max_speed_limit / min_speed_limit: double
│   ├── is_lane_ending: bool
│   ├── lane_order: uint32
│   └── ...
├── left_road_boudary: RoadBoundaryPoint[] (x, y, type)
├── right_road_boudary: RoadBoundaryPoint[]
└── error_code: uint32
```

### 展示方案

| 几何层 | 说明 |
|--------|------|
| **车道线 (lane_mark)** | `pts_vehicle_coord` → 3D 折线；或 `CubicCurve` 参数方程采样绘制曲线 |
| **车道中心线 (lane_info)** | `pts_center` → 3D 折线 (低透明度实线)；或 `curve_center` 采样 |
| **道路边界** | `left_road_boudary` / `right_road_boudary` → 散点连线 (不同颜色) |
| **车道区域** | `lane_info.width` + 中心线 → 半透明带状面 |

| Label 层 | 内容 | 位置 |
|----------|------|------|
| 车道线 ID | `mark_id={id}` | 沿车道线标注 |
| 车道 ID | `lane_id={lane_id}` | 车道中心线居中 |
| 限速 | `{min}~{max} km/h` | 车道内 |
| 车道类型 | `lane_type` 枚举值 | 跟随车道 ID |
| 车道线类型 | `type` + `color` 枚举值 | 跟随车道线 |
| 车道结束标记 | `is_lane_ending ? "END"` | 车道末端 |

---

## 3. EmObstacles

**来源**: `perception_em_msgs.msg.EmObstacles`

### 结构概览

```
EmObstacles
├── header
├── common_header
├── localize_state: LocalizeState
├── em_obstacle: EmObstacle[]
│   ├── id: fixed32
│   ├── timestamp: double
│   ├── position: Point3D(x, y, z)
│   ├── velocity: Point3D(x, y, z)
│   ├── acceleration: Point3D(x, y, z)
│   ├── theta: double (朝向角)
│   ├── length / width / height: double
│   ├── type: uint32
│   ├── sub_type: uint32
│   ├── polygon_point: Point3D[]
│   ├── tracking_time: double
│   ├── fusion_state: sfixed32
│   ├── message_source: uint32
│   ├── lane_ids: fixed32[]
│   ├── measurements: SensorMeasurement[]
│   │   ├── sensor_id: string
│   │   ├── position: Point3D
│   │   ├── velocity: Point3D
│   │   ├── theta / state_theta: double
│   │   ├── existence_prob_score: double
│   │   └── is_truncated: bool
│   └── trajectory: ObsTrajectory
│       └── trajectory_points: Point3D[]
└── error_code: uint32
```

### 展示方案

| 几何层 | 说明 |
|--------|------|
| **3D 包围盒** | `position` + `length/width/height` → 线框立方体；或 `polygon_point` 底面 + `height` 拉伸 |
| **朝向** | `theta` → 盒顶箭头 |
| **速度矢量** | `velocity` → 从 `position` 出发的箭头 |
| **历史轨迹** | `trajectory.trajectory_points` → 散点连线 |
| **传感器测量点** | `measurements[].position` → 球形标记，按 `sensor_id` 区分颜色 |

| Label 层 | 内容 | 位置 |
|----------|------|------|
| 障碍物 ID | `id={id}` | 包围盒顶部 |
| 类型 | `type/sub_type` 枚举解析 | ID 下方 |
| 速度 | `{speed} m/s` (velocity 模长) | 包围盒侧面 |
| 融合状态 | `fusion_state` | 跟随 ID |
| 跟踪时长 | `{tracking_time}s` | 信息面板 |
| 传感器来源 | `message_source` | 信息面板 |
| 关联车道 | `lane_ids` | 信息面板 |
| 测量点浮标 | `sensor_id + prob={existence_prob_score}` | 悬浮在测量点旁 |

---

## 4. TrailerDetection

**来源**: `perception_em_msgs.msg.TrailerDetection`

### 结构概览

```
TrailerDetection
├── header
├── common_header
├── valid: bool
├── angle: double (铰接角)
├── localize_state: LocalizeState
├── head_pts: Vector3D[] (牵引车轮廓点)
└── body_pts: Vector3D[] (挂车轮廓点)
```

### 展示方案

| 几何层 | 说明 |
|--------|------|
| **牵引车轮廓** | `head_pts` → 3D 多边形线框 |
| **挂车轮廓** | `body_pts` → 3D 多边形线框 (不同颜色) |
| **铰接角** | 牵引车/挂车中心线夹角 → 弧形指示器 |

| Label 层 | 内容 | 位置 |
|----------|------|------|
| 状态 | `valid ? "有效" : "无效"` | 几何上方 |
| 铰接角 | `angle={angle}°` | 铰接点附近 |
| 牵引车 | "TRAC" | head_pts 几何中心 |
| 挂车 | "TRAILER" | body_pts 几何中心 |

---

## 5. PredictionObstacles

**来源**: `perception_em_msgs.msg.PredictionObstacles`

### 结构概览

```
PredictionObstacles
├── header
├── common_header
├── global_localize_state: LocalizeState
├── local_localize_state: LocalizeState
├── prediction_obstacle: PredictionObstacle[]
│   ├── perception_obstacle: EmObstacle (继承 #3 全部字段)
│   ├── prediction_trajectory: PredictionTrajectory[]
│   │   ├── maneuver_type: uint32
│   │   ├── probability: double
│   │   ├── trajectory: TrajectoryPoint[]
│   │   │   └── path_point: PathPoint(x,y,z,theta,kappa,...)
│   │   │   └── v / a / da / relative_time
│   │   └── approximate_length: float
│   ├── is_static: bool
│   └── is_caution: bool
└── error_code: uint32
```

### 展示方案

在 **EmObstacle 基础上叠加预测信息**：

| 几何层 (增量) | 说明 |
|---------------|------|
| **预测轨迹** | 多条 `prediction_trajectory[].trajectory` → 按 `probability` 权重绘制不同透明度/颜色的曲线 |
| **静态标记** | `is_static` → 包围盒改为灰色 |
| **警示标记** | `is_caution` → 包围盒改为橙/红色 |

| Label 层 (增量) | 内容 | 位置 |
|-----------------|------|------|
| 静态/动态 | `is_static ? "静态" : "动态"` | 包围盒上方 |
| 预测轨迹概率 | `maneuver_type + prob={probability}` | 每条轨迹线旁 |
| 轨迹时长 | `{trajectory[-1].relative_time}s` | 轨迹末端 |
| 警示 | `is_caution ? "⚠"` | 包围盒顶部 |

---

## 6. PredictionLeadVehicles

**来源**: `perception_em_msgs.msg.PredictionLeadVehicles`

### 结构概览

```
PredictionLeadVehicles
├── header
├── common_header
├── global_localize_state / local_localize_state
├── prediction_lead_vehicle: PredictionLeadVehicle[]
│   ├── id: fixed32
│   ├── global_localize_state / local_localize_state
│   ├── control_command: Control
│   ├── chassis_info: ChassisInfo
│   ├── veh_body_info: VehicleBodyInfo
│   └── prediction_obstacle: PredictionObstacle (继承 #5 全部字段)
├── pred_hmi_veh_conf: HmiVehicleConfig
└── error_code: uint32
```

### 展示方案

Lead Vehicle 是"引导车/领航车"概念，在 **PredictionObstacle 基础上叠加 V2V 信息**：

| 几何层 (增量) | 说明 |
|---------------|------|
| **V2V 标记** | 包围盒使用特殊颜色 (如金色边框) 区别于普通障碍物 |

| Label 层 (增量) | 内容 | 位置 |
|-----------------|------|------|
| 领航车 ID | `lead_id={id}` | 包围盒顶部 (优先显示) |
| 来源 | "V2V" 标记 | 跟随 ID |
| 控制指令 | `control_command` 摘要 | 信息面板 |
| 底盘信息 | `chassis_info` 摘要 (车速/档位等) | 信息面板 |

---

## 7. perception_nn_msgs/Objects

**来源**: `perception_nn_msgs.msg.Objects`

### 结构概览

```
Objects
├── header
├── common_header
└── objects: Object[]
    ├── type: Type (schema 上是 uint32 枚举；当前业务流实际承载 raw detector class id)
    ├── score: float
    ├── box3d: Box3D
    │   ├── center: float[3] (x, y, z)
    │   ├── dimensions: float[3] (l, w, h)
    │   ├── yaw: float
    │   ├── id: uint32
    │   ├── score: float
    │   └── version: string
    └── box2d: Box2D
        ├── top_left: float[2]
        ├── bottom_right: float[2]
        ├── score: string
        └── version: string
```

### 展示方案

| 几何层 | 说明 |
|--------|------|
| **3D 包围盒** | `box3d.center` + `box3d.dimensions` + `box3d.yaw` → 带朝向的线框立方体 |
| **2D 框 (图像空间)** | `box2d` → 在图像面板中叠加 2D 检测框 (非 3D 视图) |

| Label 层 | 内容 | 位置 |
|----------|------|------|
| 目标 ID | `id={box3d.id}` | 包围盒顶部 |
| 类型 | 优先按业务 `od_obj_type` 映射，如 `car` / `pedestrian` / `traffic_cone` | 与距离、置信度合并显示 |
| 置信度 | `score={box3d.score}` | 与距离、类型合并显示 |
| 尺寸 | `{l}x{w}x{h} m` | 信息面板 |

---

## 8. perception_nn_msgs/LaneLines

**来源**: `perception_nn_msgs.msg.LaneLines`

### 结构概览

```
LaneLines
├── header
├── common_header
└── lanelines: LaneLine[]
    ├── id: sfixed32
    ├── scene_type: LaneLineSceneType (uint32)
    ├── position: LaneLinePosition (int32, 左/右)
    ├── line3d: SplitLine3F[]
    │   ├── points: PointXYZ[] (x, y, z: float)
    │   ├── line_curve: LineCurve (xmin, xmax, curve[])
    │   ├── color: LaneLineColor (uint32)
    │   └── type: LaneLineType (uint32)
    └── line2d: SplitLine2F[]
        ├── points: PointXY[] (x, y: float)
        ├── line_curve: LineCurve
        ├── color: LaneLineColor
        ├── type: LaneLineType
        └── cross_point: PointXYZI (x, y, z, intensity)
```

### 展示方案

| 几何层 | 说明 |
|--------|------|
| **3D 车道线** | `line3d[].points` → 3D 折线；或 `line_curve` 拟合曲线 |
| **道路面** | 相邻车道线之间 → 半透明面 (按 `scene_type` 区分颜色) |
| **2D 车道线 (图像空间)** | `line2d[].points` → 图像面板叠加 (非 3D 视图) |

| Label 层 | 内容 | 位置 |
|----------|------|------|
| 车道线 ID | `lane_id={id}` | 沿车道线 |
| 线型 + 颜色 | `type` + `color` 枚举解析 | 跟随 ID |
| 位置 | `position` (左/右/中心) | 跟随 ID |
| 场景类型 | `scene_type` 枚举解析 | 信息面板 |

---

## 优先级排序

按可视化价值和实现难度的 ROI 排序：

| 优先级 | 消息 | 理由 |
|--------|------|------|
| **P0** | EmObstacles | 核心障碍物，有 box + polygon + velocity，label 信息丰富 |
| **P0** | EmLanes | 核心车道线/道路结构，几何和 label 都关键 |
| **P1** | PredictionObstacles | 在 EmObstacle 上叠加预测轨迹 |
| **P1** | nn/Objects | 神经网络的检测结果，box3d + score |
| **P1** | nn/LaneLines | 神经网络的车道线结果 |
| **P2** | SensorFrameMessage | 原始传感器帧，ObjectMessage 有 polygon/direction/velocity |
| **P2** | PredictionLeadVehicles | V2V 领航车，字段丰富但依赖 V2V |
| **P3** | TrailerDetection | 挂车检测，铰接角 + 轮廓点 |

---

## Label 渲染通用样式建议

| 元素 | 样式 |
|------|------|
| 障碍物 ID | 白色粗体，包围盒顶部居中 |
| 类型名称 | 灰色，ID 下方 |
| 速度 | 绿色，包围盒侧面 |
| 置信度 | 百分比格式，类型后 `(95%)` |
| 轨迹标签 | 沿轨迹线 1/3 处，半透明背景 |
| 车道线 ID | 沿车道线方向居中，小字号 |
| 限速 | 黄色，车道内居中 |
