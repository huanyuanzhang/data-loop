---
title: Inner OCC 多边形
sidebar_topic: /perception/em/inner/occ_polygons
order: 20
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/builtinConverters.ts
last_updated: 2026-09-15
---

# Inner OCC 多边形（/perception/em/inner/occ_polygons）

`/perception/em/inner/occ_polygons` 是 Inner 下独立的 OCC 多边形 topic，它使用消息 schema
`perception_em_msgs.msg.OccPolygons`，由通用 `OccPolygons` converter 转成 3D MarkerArray。

## Topic 匹配关系

渲染器不是按 topic 名称写死一套独立实现，而是按消息 schema 注册 converter。因此当前
以下 topic 会进入同一条 `OccPolygons` 渲染路径：

| Topic                               | 消息 schema                          | 说明                               |
| ----------------------------------- | ------------------------------------ | ---------------------------------- |
| `/perception/em/inner/occ_polygons` | `perception_em_msgs.msg.OccPolygons` | Inner OCC 多边形                   |
| `/perception/nn/vocc_polygons`      | `perception_em_msgs.msg.OccPolygons` | NN VOCC 多边形，共用字段和几何转换 |

这条路径与 `/perception/em/occ_polygons` 不同。后者使用
`perception_em_msgs.msg.OccObstacles`，消息字段是 `occ_obstacles[].occ_points`，还会生成
速度、加速度、朝向和标签等辅助图元；Inner `OccPolygons` 只读取
`occ_polygons[].points`。

## 字段到图元的渲染逻辑

每条消息先输出 `DELETEALL`，再根据当前帧的 `occ_polygons[]` 生成图元：

| 输入字段                             | 生成图元       | 规则                                    |
| ------------------------------------ | -------------- | --------------------------------------- |
| `occ_polygons[].points`，至少 3 个点 | `polygon_fill` | 使用点集生成三角扇填充，透明度约为 0.25 |
| `occ_polygons[].points`，至少 3 个点 | `polygon`      | 生成闭合多边形轮廓                      |
| `occ_polygons[].points`，恰好 2 个点 | `polygon`      | 生成线段，不生成填充                    |
| 点数少于 2 个                        | 无             | 当前多边形跳过                          |

该消息没有 `type`、`sub_type`、速度、加速度或目标 ID，因此不会按障碍物类型着色，
也不会生成 `box`、`label`、`velocity`、`accel` 或 `heading` 子图层。几何固定放在
`vehicle` 坐标系，点的高度使用约 `z = 0.05m`。

## 如何在 3D 面板中查看

1. 打开 3D 面板设置 → **Topics**。
2. 展开 `/perception/em/inner/occ_polygons`，打开 topic 及其 `polygon` 或
   `polygon_fill` 子项。
3. 打开画布图例，确认当前 topic 的 OCC/Polygon 图例和图层显隐。

当前图例名称为 `Inner OCC Polygon`，轮廓颜色为橙色；普通 `/perception/em/occ_polygons`
仍使用绿色 `OCC Polygon`，两者不要混淆。

## 看不到时排查

| 现象                     | 排查方向                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Topic 不出现在列表       | 检查录包是否发布 `/perception/em/inner/occ_polygons`，以及消息 schema 是否为 `perception_em_msgs.msg.OccPolygons`。 |
| 有 topic 但没有图形      | 检查当前帧是否有 `occ_polygons[]`，并确认每个多边形至少有 2 个有效点。                                              |
| 只有轮廓没有填充         | 只有 2 个点时本来就不会生成填充；3 点以上时检查 `polygon_fill` 子项和透明度。                                       |
| 误以为应出现目标框或标签 | 该 topic 只有二维点集；需要 `occ_obstacles[]` 及对应辅助字段时，应检查 `/perception/em/occ_polygons`。              |
| 画面位置不对             | 检查消息时间戳和 `vehicle` 坐标系变换；该业务 converter 不使用传感器 frame 重新解释点坐标。                         |
