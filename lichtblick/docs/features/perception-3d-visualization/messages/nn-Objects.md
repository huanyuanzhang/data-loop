# nn/Objects

> 来源: `perception_nn_msgs.msg.Objects`
> Proto: `proto/interface_msgs/perception_nn_msgs/proto/Objects.proto`, `Object.proto`, `Type.proto`

## Proto 字段完整定义

```
Objects
├── header, common_header
└── objects: Object[]
    ├── type: Type { type: uint32 }    # schema 上是 TypeType；当前业务流实际承载 raw detector class id
    ├── score: float                   # 置信度
    ├── box3d: Box3D
    │   ├── center: float[3]           # (x, y, z)
    │   ├── dimensions: float[3]       # (l, w, h)
    │   ├── yaw: float                 # 朝向角
    │   ├── id: uint32                 # 目标 ID
    │   ├── score: float               # box 置信度
    │   └── version: string
    └── box2d: Box2D                   # 图像空间 (非 3D 视图)
        ├── top_left: float[2]
        ├── bottom_right: float[2]
        └── score, version
```

## Schema 枚举对照

### TypeType (perception_nn_msgs)

| 值  | 名称                          | 中文         |
| --- | ----------------------------- | ------------ |
| 0   | OBJECT_TYPE_UNKNOWN           | 未知         |
| 1   | OBJECT_TYPE_UNKNOWN_MOVABLE   | 未知可移动   |
| 2   | OBJECT_TYPE_UNKNOWN_UNMOVABLE | 未知不可移动 |
| 3   | PEDESTRIAN                    | 行人         |
| 4   | BICYCLE                       | 自行车       |
| 5   | VEHICLE                       | 车辆         |
| 6   | BARRIER                       | 障碍物       |

## 当前业务语义

当前接入的 `/perception/nn/{fuod,lod}` 并没有严格按 `Type.proto` 的 0-6 大类编码；上游实际把 detector raw class id 塞进了 `objects[].type.type`。

3D label 现在优先按业务 `od_obj_type` 映射显示，例如：

| raw id | label            |
| ------ | ---------------- |
| 1      | `bicycle`        |
| 3      | `bus`            |
| 4      | `car`            |
| 9      | `heavy_truck`    |
| 13     | `pedestrian`     |
| 17     | `traffic_cone`   |
| 18     | `trailer`        |
| 19     | `tricycle`       |
| 20     | `truck`          |
| 21     | `van`            |
| 23     | `freight_hauler` |
| 24     | `transporter`    |

未命中该业务映射时，才回退到 `Type.proto` 大类名，再回退到 `TYPE_<n>`。

## 展示策略

> 展示结构对齐 RViz `/debug_tool/perception/viz/object`；不同 NN topic 使用 RViz 对应的固定 box 颜色，不按 `type` 区分，参考 [../visualconfig/perception-prediction-visualization.md](../visualconfig/perception-prediction-visualization.md)

### 几何层

| 元素        | 字段                            | 渲染方式    | 颜色            | 透明度层次          |
| ----------- | ------------------------------- | ----------- | --------------- | ------------------- |
| **3D bbox** | box3d.center + dimensions + yaw | cube + edge | 按 topic 固定色 | 0.2 fill / 0.7 edge |

### Label 层

```
#ID
34.2m 95% car
```

- 字体: 12px, `billboard + scale_invariant`
- 业务上优先显示 raw detector class label，如 `car` / `pedestrian` / `traffic_cone`
- 置信度优先使用 `box3d.score`，缺失时回退 `objects[].score`
- 非 TF 的 `header.frame_id`（如 `nn_models/*.hbm`）统一回落到 `vehicle`

### 设计决策表

| 决策项     | 选择                          | 理由                                                |
| ---------- | ----------------------------- | --------------------------------------------------- |
| bbox 颜色  | topic 固定色、低透明          | 对齐 RViz perception/viz/object，不按 type 区分     |
| Label 字体 | 固定屏幕 12px                 | 与主障碍物 label 保持一致，缩放时优先保证可读性     |
| 置信度显示 | 百分比                        | 直观理解，如 95%                                    |
| 类型显示   | 优先按业务 `od_obj_type` 映射 | 上游未严格按 `Type.proto` 0-6 大类编码              |
| 坐标系     | `vehicle`（归一化）           | 上游 `frame_id` 可能是模型名，不可直接作为 3D frame |
| 无速度箭头 | -                             | NN 输出仅 bbox，无 velocity 字段                    |

### 已实现

- [x] 3D 包围盒渲染
- [x] 两行 Label (ID / 距离 + 置信度 + 业务类型)

### 待增强

- [ ] 如果上游后续单独补出 `sub_type` 字段，再决定是否替换当前 raw class label
- [ ] 与图像 2D Box 联动

## 代码位置

`packages/suite-base/src/messageConverters/obstacleConverters.ts` → `nnObjectsConverter`
