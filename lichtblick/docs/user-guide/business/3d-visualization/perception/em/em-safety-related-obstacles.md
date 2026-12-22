---
title: EM 安全相关障碍物
sidebar_topic: /perception/em/safety_related_obstacles
order: 100
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TopicMarkers.ts
last_updated: 2026-09-11
---

# EM 安全相关障碍物

保持 `ego_model`，只打开 `/perception/em/safety_related_obstacles`。展开 topic、分类小三角和 topic 详情小三角，核对安全相关目标的框、标签、方向和速度标记。

![安全相关障碍物 topic 子项、3D 目标与图例](../../../../images/3d-em-safety-related-obstacles.png)

## 数据组成与渲染规则

该层沿用障碍物类型、尺寸、航向和速度字段的 Marker 规则，但只呈现安全相关目标。截图中 `accel`、`box`、`edge`、`heading`、`label`、`measurement`、`polygon`、`velocity` 均可单独控制；标签会保留安全标识，颜色与普通 EM 障碍物按同一语义映射。

## 看不到时排查

### 字段到图元的渲染逻辑

该 topic 仍由 `emObstaclesConverter` 逐目标读取 `em_obstacle[]`。`position`、`length/width/height`、`theta` 生成 `box`、`edge`、`heading`；速度模长大于 `0.1m/s` 才有 `velocity`，加速度模长大于 `0.05m/s²` 才有 `accel`，`polygon_point[]` 至少 3 点才有 `polygon`，测量点和历史轨迹分别进入 `measurement`、`trajectory`。topic 路径包含 `safety_related` 时框/边覆盖为橙红色，标签前缀为 `⚠`，但 `type/sub_type` 仍用于类型文字。

安全 topic 的 `showDebugObstacles` 规则与普通 EM 相同：开关打开时只保留 `is_debug_obstacle` 缺失或等于 `1` 的目标；每帧 `DELETEALL + 当前快照`，因此安全目标离开数组后会立即消失。

当前帧没有安全相关目标时图例仍可能存在但画布为空；同时检查 `box`、`label`、`heading`、`velocity` 子项、消息时间戳和 TF。
