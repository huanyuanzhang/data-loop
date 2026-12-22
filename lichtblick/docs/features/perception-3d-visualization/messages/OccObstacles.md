# OccObstacles

> 来源: `perception_em_msgs.msg.OccObstacles` → `OccObstacle[]`
> Proto: `proto/perception_em_msgs(2)/proto/OccObstacles.proto`

## Proto 字段摘要

```
OccObstacles
├── header, common_header, localize_state, error_code
└── occ_obstacles: OccObstacle[]
    ├── timestamp: double
    ├── id: uint32
    ├── occ_points: Point2D[]         # 占用区域二维轮廓
    ├── velocity: Point3D
    ├── acceleration: Point3D
    ├── type: uint32
    ├── sub_type: uint32
    ├── tracking_time: double
    ├── lane_ids: uint32[]
    ├── fusion_state: int32
    └── platoon_veh_order: int32
```

## 展示策略

`OccObstacle` 没有 `position/length/width/height/theta` 这类 3D bbox 字段，不能直接复用 `EmObstacle` 的立方体画法；当前实现改为在 3D 面板中展示与 `EmObstacle` 风格接近的 footprint 版本：

| 元素           | 字段                   | 渲染方式                                 | 说明                                                                               |
| -------------- | ---------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------- |
| footprint fill | `occ_points[]`         | `TRIANGLE_LIST` 半透明填充（alpha 0.45） | 普通 `/perception/em/occ_polygons` 固定绿色；`*_target` 固定红色；OCC 无 3D 包围盒 |
| footprint edge | `occ_points[]`         | `LINE_LOOP` 闭合轮廓                     | 与 RViz 对齐：普通 OCC 绿色，目标 OCC 红色                                         |
| heading        | `velocity` 或轮廓主边  | `ARROW`                                  | 有速度时跟随速度方向，静止时回退到最长边方向                                       |
| velocity       | `velocity`             | `ARROW`                                  | 蓝→红速度渐变，起点位于 footprint 前缘                                             |
| accel          | `acceleration`         | `ARROW`                                  | 橙色加速度箭头                                                                     |
| label          | `id/type/sub_type/...` | `TEXT_VIEW_FACING`                       | `#ID OCC` + 距离/速度/类型 + tracking time/尺寸/lane ids                           |

## 标签格式

```
#42 OCC
18.3m 2.6m/s CONE
0.35s 1.2x0.8 101,102
```

## 代码位置

`packages/suite-base/src/messageConverters/obstacleConverters.ts` → `occObstaclesConverter`
