---
title: NN OCC 体素
sidebar_topic: /perception/nn/occ
order: 82
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/NNOccupancy.ts
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts
last_updated: 2026-09-23
---

# NN OCC 体素（/perception/nn/occ）

保持 `ego_model`，只打开 NN OCC/VOCC 对应的 occupancy topic。左侧展开 `/perception/nn/occ`，打开体素显示后，可以在图例中核对状态/类型和语义颜色。

![NN OCC 体素图层、目标过滤设置和图例](../../../../images/nn-occ.png)

## 数据组成与渲染规则

`perception_nn_msgs.NNOccupancy` SceneExtension 将占用数据转换为 3D 体素/多边形图元，按 occupancy 状态、置信度和高度表达颜色与透明度。它与 `/perception/nn/vocc_polygons` 的多边形 converter 是不同渲染路径。

### sparse / dense 两条输入路径

| 输入                           | 判断与坐标计算                                                                                 | 显示                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `sparse.voxels[]`              | 读取 `vx/vy/vz`、`voxel_size_m`、`origin_*`；`type=0` 或非法体素跳过；六邻居齐全的内部体素剔除 | 实例化 voxel cube；ground/type=1 默认隐藏，occupied/type=2 和新类型默认显示 |
| `dense.nx/ny/nz` + `occ_state` | 维度必须为正且数组长度足够；按 `layout` 在 xyz/zyx 顺序扫描                                    | free/unknown 由 `showFree`/`showUnknown` 控制，occupied 按状态着色          |
| `semantic_id`、`surface_type`  | 有效时优先于 state/type                                                                        | 选择语义颜色；score 进入 alpha                                              |

仅支持 `COMPRESSION_NONE`；压缩类型未知时整帧不画。`maxVoxels` 默认 200000、上限 320000，超过时截断而不是阻塞渲染线程。输出使用 `vehicle` 车体系，不能把消息自身 frame 当成可变换的点云 frame。

### 一帧 mock 数据会画成什么

下面是为说明展示规则而简化的 **sparse 示例**，不是录包中的真实一帧；省略了时间戳等无关字段。假设 3D 中的 `vehicle` 坐标轴为 X 向前、Y 向左、Z 向上，且暂时没有额外的车体 TF 位移：

```json
{
  "origin_x_m": -1,
  "origin_y_m": 0,
  "origin_z_m": -0.4,
  "voxel_size_m": [0.5, 0.5, 0.2],
  "compression": 0,
  "sparse": {
    "voxels": [
      { "vx": 0, "vy": 0, "vz": 0, "voxel_type": 2, "voxel_score": 0.9 },
      { "vx": 1, "vy": 0, "vz": 1, "voxel_type": 2, "voxel_score": 0.7 },
      { "vx": 1, "vy": 1, "vz": 2, "voxel_type": 1, "voxel_score": 0.8 },
      { "vx": 2, "vy": 1, "vz": 2, "voxel_type": 2, "voxel_score": 0.4 }
    ]
  }
}
```

每个轴的格子中心 = `origin + (索引 + 0.5) × 该轴体素尺寸`。立方体以该点为中心，长宽高为 `0.5 × 0.5 × 0.2 m`，而不是在索引位置画一个点：

| `(vx, vy, vz)` | 中心 `(x, y, z)` m | Z 占据范围 m | 默认是否显示、为什么 |
| -------------- | ------------------- | ------------ | -------------------- |
| `(0, 0, 0)` | `(-0.75, 0.25, -0.3)` | `-0.4 ～ -0.2` | 显示；`type=2`（占用） |
| `(1, 0, 1)` | `(-0.25, 0.25, -0.1)` | `-0.2 ～ 0` | 显示；虽然 `vz > 0`，仍在地面下方 |
| `(1, 1, 2)` | `(-0.25, 0.75, 0.1)` | `0 ～ 0.2` | 不显示；`type=1`（地面）默认关闭 |
| `(2, 1, 2)` | `(0.25, 0.75, 0.1)` | `0 ～ 0.2` | 显示；`type=2`（占用） |

所以默认画面是 **3 个占用方块**：两个在 `z=0` 以下、一个在 `z=0` 以上。打开 ground/type 1 子图层后，第四个地面方块才出现。颜色先取有效的 `semantic_id`，其次取 `surface_type`，都没有时按 `voxel_type` 着色；`voxel_score` 影响颜色亮度，不改变几何位置。真实数据若有同类型的上下左右前后六个邻居，位于内部的 sparse 方块还会被剔除，只保留外表面。

对这组 mock 数据，字段填 `/perception/nn/occ.sparse.voxels[:].vz`、比较 `> 0`，仍会留下第二、第四个占用方块；改成 `>= 2` 后只剩第四个占用方块（若打开 ground，还会看到第三个）。`vz` 阈值要随这一帧的 `origin_z_m` 和体素高度重新计算，不能照搬到其他数据。

## 按字段过滤体素

在 3D 面板的 **Settings → Topics** 中展开 `/perception/nn/occ`，展开“目标过滤”，然后：

1. 开启“启用目标过滤”。
2. 在“字段”中选择当前消息 payload 里的逐体素字段。填写格式和 `[:]` 数组切片规则见[消息路径语法](../../../panels/message-path-syntax)。
3. 选择比较方式（`>`、`>=`、`=`、`<=`、`<`），并输入比较值。

| payload | 常用字段路径                                      | 示例含义                                             |
| ------- | ------------------------------------------------- | ---------------------------------------------------- |
| Sparse  | `/perception/nn/occ.sparse.voxels[:].voxel_score` | 只显示 score 大于阈值的体素                          |
| Sparse  | `/perception/nn/occ.sparse.voxels[:].voxel_type`  | 按体素类型编号比较                                   |
| Sparse  | `/perception/nn/occ.sparse.voxels[:].vz`          | 按体素 Z 索引比较；`vz > 0` 不是实际空间坐标 `z > 0` |
| Dense   | `/perception/nn/occ.dense.occ_prob[:]`            | 只显示概率大于阈值的体素                             |
| Dense   | `/perception/nn/occ.dense.occ_state[:]`           | 按 unknown/free/occupied 状态编号比较                |

Sparse 的 `surface_type[:]`、`semantic_id[:]` 和 Dense 的 `surface_type[:]` 也可用于比较。过滤在
`maxVoxels` 截断前执行。若开启后画布为空，先确认消息使用 `sparse` 还是 `dense`，再确认字段路径与 payload
匹配、字段有值，并检查阈值单位和值域。当前过滤只比较消息中的单个字段，不会根据 `origin_z_m`、体素尺寸和
索引计算空间坐标；需要按实际空间高度筛选时，应使用上游提供的世界坐标字段或先转换消息。

## 图例如何对应

`/perception/nn/occ` 使用独立的 **NN OCC** 图例，不使用普通 OCC 障碍物的速度箭头、目标 ID 标签或障碍物类型色板。展开图例后可以看到：

- 体素状态/类型：地面 `type 1`、占用 `type 2`、dense free/unknown 状态。
- 如果消息提供 `surface_type` 或 `semantic_id`，它们优先于 state/type 着色，图例会列出路沿、墙体、植被、车辆、行人、自行车/三轮车和锥桶等代表色。
- `voxel_score` 只调整颜色亮度；图例展示的是基础颜色，不代表每个体素的实际置信度亮度。

如果看到“速度箭头、ID 标签、障碍物类型”等条目，说明运行的前端版本仍使用了通用 OCC 图例规则，需要重新加载包含 NN OCC 精确 topic 匹配的版本。

## 看不到时排查

确认录包中存在匹配的 NN OCC schema、体素数据没有被过滤、topic 与子图层已打开，并检查坐标系和 TF。
