# EmObstacles

> 来源: `perception_em_msgs.msg.EmObstacles` → `EmObstacle[]`
> Proto: `proto/interface_msgs/perception_em_msgs/proto/EmObstacle.proto`

## Proto 字段完整定义

```
EmObstacles
├── header, common_header, localize_state, error_code
└── em_obstacle: EmObstacle[]
    ├── timestamp: double              # 传感器时间戳
    ├── id: fixed32                    # 障碍物 ID
    ├── position: Point3D(x,y,z)       # 底面中心位置 (车身坐标系)
    ├── velocity: Point3D(x,y,z)       # 速度 (m/s)
    ├── acceleration: Point3D(x,y,z)   # 加速度 (m/s²)
    ├── position_covariance: double[9]
    ├── velocity_covariance: double[9]
    ├── acceleration_covariance: double[9]
    ├── theta: double                  # 朝向角 (rad)
    ├── length: double                 # 长度 (m)
    ├── width: double                  # 宽度 (m)
    ├── height: double                 # 高度 (m)
    ├── type: uint32                   # EmObstacleType 枚举
    ├── sub_type: uint32               # ObjectSemanticType 枚举
    ├── lane_ids: fixed32[]            # 关联车道 ID
    ├── polygon_point: Point3D[]       # 多边形轮廓点
    ├── tracking_time: double          # 跟踪时长 (s)
    ├── fusion_state: sfixed32         # 融合状态
    ├── message_source: uint32         # 0=本车, 1=V2X, 2=融合
    ├── follow_platoon_front: uint32
    ├── platoon_veh_order: int32
    ├── measurements: SensorMeasurement[]
    │   ├── sensor_id: string
    │   ├── position: Point3D
    │   ├── velocity: Point3D
    │   ├── theta, state_theta: double
    │   └── existence_prob_score: double
    ├── trajectory: ObsTrajectory
    │   └── trajectory_points: Point3D[]
    ├── v2v_chassis_acceleration: double
    └── v2v_yawrate: double
```

## 枚举对照

### EmObstacleType (type)

| 值  | 名称              | 中文         |
| --- | ----------------- | ------------ |
| 0   | UNKNOWN           | 未知         |
| 1   | UNKNOWN_MOVABLE   | 未知可移动   |
| 2   | UNKNOWN_UNMOVABLE | 未知不可移动 |
| 3   | PEDESTRIAN        | 行人         |
| 4   | BICYCLE           | 自行车       |
| 5   | VEHICLE           | 车辆         |

### ObjectSemanticType (sub_type)

| 值    | 名称                | 中文       |
| ----- | ------------------- | ---------- |
| 3     | ST_CAR              | 轿车       |
| 4     | ST_VAN              | 面包车     |
| 5     | ST_TRUCK            | 卡车       |
| 6     | ST_BUS              | 巴士       |
| 7     | ST_CYCLIST          | 骑行者     |
| 8     | ST_MOTORCYCLIST     | 摩托车     |
| 9     | ST_TRICYCLIST       | 三轮车     |
| 10    | ST_PEDESTRIAN       | 行人       |
| 11    | ST_TRAFFICCONE      | 锥桶       |
| 14    | ST_TRAFFICCONE_DOWN | 倒锥桶     |
| 15    | ST_SAFETY_TRIANGLE  | 三角警示牌 |
| 17    | ST_VEGETATION       | 植被       |
| 18    | ST_FENCE            | 护栏       |
| 19-24 | ST*BARRIER*\*       | 各种障碍物 |

### message_source

| 值  | 名称         | 中文 |
| --- | ------------ | ---- |
| 0   | HOST_VEHICLE | 本车 |
| 1   | V2X          | V2X  |
| 2   | FUSION       | 融合 |

## 展示策略

> 展示风格采用 Dreamview 障碍物类型语义色，参考 [../visualconfig/perception-prediction-visualization.md](../visualconfig/perception-prediction-visualization.md)

### 几何层 (所有数据都存在时全部渲染)

| 元素           | 字段                           | 渲染方式                               | 颜色                                           | 透明度层次 | 优先级 |
| -------------- | ------------------------------ | -------------------------------------- | ---------------------------------------------- | ---------- | ------ |
| **3D bbox**    | position + l/w/h + theta       | cube, z+=h/2                           | 按 `type/sub_type` 语义色；安全 topic 为红橙色 | 0.2 背景层 | P0     |
| **速度箭头**   | velocity                       | arrow, 长度≈speed\*0.45, 约束在 0.8-6m | 蓝→红速度渐变（0-35m/s）                       | 1.0 最清晰 | P1     |
| **加速度箭头** | acceleration                   | arrow, 长度=accel\*0.5, max=1.5m       | 橙色 (1,0.5,0)                                 | 1.0 最清晰 | P1     |
| **多边形轮廓** | polygon_point[]                | LINE_LOOP 自动闭合 (thickness 0.08)    | 橙色 (1,0.5,0)                                 | 0.8 强调层 | P2     |
| **历史轨迹**   | trajectory.trajectory_points[] | line strip (thickness 0.06)            | 蓝色 (0.5,0.5,1)                               | 1.0 最清晰 | P2     |
| **曲线轨迹**   | trajectory.trajectory_curve    | CubicCurve 采样 20 点                  | 黄色 (1,0.8,0)                                 | 1.0 最清晰 | P2     |
| **测量点**     | measurements[].position        | sphere (r=0.12)                        | 绿色 (0,1,0.5)                                 | 1.0 最清晰 | P3     |

### Label 层（当前实现）

```
#123 HOST
23.4m 12.5m/s CAR
0.18 4.8x2.0x1.7
```

- 第一行：`ID + 来源`，例如 `#123 HOST`；安全 topic 时 ID 变为 `⚠123`
- 第二行：`距离 + 速度 + sub_type`
- 第三行：直接显示 `theta + size(length x width x height)` 的值，不再显示字段名前缀
- 固定屏幕字号：主标签 `10px`，`billboard + scale_invariant`
- 位置：bbox 顶部 + 0.7m，使用右侧锚点并向左偏移 14px
- 来源映射: 0→`HOST`, 1→`V2X`, 2→`FUSION`

### Safety-related AEB 标识

`AebTargets` extension 读取 `/perception/em/safety_related_obstacles` 的零基下标 `1`、`3`、`5`。槽位必须包含 `id > 0`；该 ID 必须在 `/perception/em/obstacles` 中找到有效障碍物，空 protobuf 占位对象与未匹配 ID 都不会产生标识。标识输出到合成 `safety_aeb_targets` topic 的 `aeb` namespace，位置使用匹配普通障碍物的尾部 `position - heading * (length / 2 + 0.4m)`，高度为 `position.z + height + 0.6m`。红色中心文本使用白色 alpha 0.92 底板，并由八个黑色、2px 屏幕偏移的透明底副本描边；默认世界模式固定为 `1.2m`，屏幕固定模式为 `26px`。

该规则不读取 `platoon_veh_order`、`type`、速度或其他业务字段来选择 AEB 槽位；ID 仅用于和普通 EM 目标关联。普通 `/perception/em/obstacles` 的 `showDebugObstacles` 过滤同样用于 AEB-T，因此被过滤的 debug 障碍物不会残留警示文字。默认 layout 隐藏原始 safety topic，开启 `safety_aeb_targets.aeb`；需要排障时可在 3D 设置中单独开启原始 topic。

### 设计决策表

| 决策项         | 选择                                                              | 理由                                                             |
| -------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| bbox 颜色      | 按 `type/sub_type` 使用 Dreamview 语义色，安全 topic 覆盖为红橙色 | 直接区分 EM 障碍物类别；安全目标保持醒目                         |
| 速度箭头颜色   | 蓝→红速度渐变                                                     | 与 planning/prediction traj 保持统一速度语义，低速更冷、高速更热 |
| 加速度箭头颜色 | 橙色 (1,0.5,0,1)                                                  | 橙色表示变化，区别于速度                                         |
| 多边形轮廓颜色 | 橙色 (1,0.5,0,0.8)                                                | 强调层，补充 bbox 边界信息                                       |
| 历史轨迹颜色   | 蓝色 (0.5,0.5,1,1)，线宽 0.06                                     | 区别于规划轨迹（青紫渐变）和预测轨迹，同时保持原有可见性           |
| 来源标注       | 第一行短英文来源名显示                                            | 缩短主标签宽度，同时保留来源可辨识性                             |

### 已实现

- [x] 3D 包围盒渲染
- [x] 速度矢量箭头
- [x] 加速度矢量箭头
- [x] 多边形轮廓 (LINE_LOOP 自动闭合)
- [x] 历史轨迹点渲染
- [x] CubicCurve 曲线轨迹渲染
- [x] 传感器测量点
- [x] 三行合并 Label（来源+ID / 距离速度类型 / theta+size）
- [x] safety topic 在数组下标 `1`、`3`、`5` 的 ID 关联普通 EM 障碍物，并在其尾部显示白底红字的 `safety_aeb_targets.aeb` `AEB-T` 描边文本
- [x] 当前 lead 高亮（主、从 `/perception/em/predictionleadervehicle` 的完整数组由原 topic converter 直接显示；对应 prediction topic 可见时，普通 EM 按 `platoon_veh_order == 0` 排除重复实体）
- [x] 主、从 predictionleadervehicle topic 直接绘制领航车模型；obstacle `length` 大于固定车头长度时绘制挂车，并使用消息内 `tralier_valid/tralier_angle` 控制挂角

### 待增强

- [ ] covariance 协方差可视化
- [ ] v2v_chassis_acceleration / v2v_yawrate V2V 数据展示

## 代码位置

`packages/suite-base/src/messageConverters/obstacleConverters.ts` → `emObstaclesConverter`
