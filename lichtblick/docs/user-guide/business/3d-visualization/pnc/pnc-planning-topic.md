---
title: PNC 规划
sidebar_topic: /pnc/planning
order: 10
feature_id: pnc
source_paths:
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
ai:
  capabilities: [topic.schema, topic.sample]
last_updated: 2026-10-13
---

# PNC 规划（/pnc/planning）

> 开发指导：[PNC 可视化](../../../../features/pnc/README.md)

PNC 规划用于对比执行轨迹与候选轨迹，查看候选 cost、规划状态和决策围栏。

在 **3D 面板 → 面板设置 → Topics** 中打开 `/pnc/planning`，展开 topic 后打开 `candidate_traj`，即可同时显示候选线和 cost 文字；打开 `traj` 可对比执行轨迹。保持 `ego_model` 作为车体位置基准，展开图例中的 **Planning** 可查看颜色含义。

![PNC 规划 topic、3D 结果与展开后的图例详情](../../../images/3d-pnc-planning.png)

## 数据组成与渲染规则

规划消息被转换为规划轨迹、候选路径或目标点 Marker。完整的字段判断、fence 门槛、决策图标来源、namespace 和生命周期见 [3D 渲染逻辑](../common/rendering-logic#planningconverter-pncplanning)。

这里的关键核对点是：`path_point[]` 生成 `path/path_anchor`，`trajectory_point[]` 生成按 `v` 速度着色的 `traj`，`candidate_trajectory[]` 按 `cost` 升序最多保留 3 条；停车位必须满足 `parking_space.id >= 0` 且 polygon 至少 3 点。主决策由 `estop`、停车请求和变道字段合成，障碍物决策字段名是源码中的 `obstalce_decision`，只有 STOP/FOLLOW/OVERTAKE 且 `fence_point.x/y` 有限时才生成 fence。

### 字段到图元的逐项映射

| 字段                                  | 显示条件                          | namespace / 图元                     | 具体规则                                                                                       |
| ------------------------------------- | --------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `path_point[]`                        | 有效点数 `>1`                     | `path` / `WIDE_LINE_STRIP`           | 取每点 `x/y`，z=`0`；`PLANNING_PATH_COLOR`，alpha=`0.85`，宽=`0.35`                            |
| `path_point[]`                        | 同上                              | `path_anchor` / `SPHERE_LIST`        | 长度 `>120` 时每 12 点取一，否则每 8 点取一，并保留末点                                        |
| `trajectory_point[].path_point.{x,y}` | 有效点数 `>1`                     | `traj` / `LINE_STRIP`                | z=`0.1`；每点用 `trajectory_point[].v` 调用 `speedToTrajectoryColor()`，alpha=`0.5`，宽=`1.3`  |
| `candidate_trajectory[]`              | 每条有效点数 `>1`                 | `candidate_traj` / `LINE_STRIP` + `TEXT_VIEW_FACING` | cost 升序最多 3 条候选线及各自的 cost 标签，颜色、透明度和高度见下表 |
| `parking_space.id` + `polygon[]`      | id 为 number 且 `>=0`，点数 `>=3` | `parking_space` / `LINE_LOOP`        | 绿色 alpha=`0.5`，宽=`0.3`；负 id 或少于 3 点不画                                              |

`planning_info` 只在 `trajectory_point[]` 非空时显示，由 `target_speed`、`stage_type`、`scenario_type`、`lane_id`、`target_lane_id`、`error_code` 拼成 `PLAN ...` 标签。

### 候选轨迹与 cost 标签

![candidate_traj 开关、三条候选轨迹的 cost 标签与对应图例，红色箭头标出候选线位置](../../../images/3d-planning-condidate_traj.png)

截图中的宽蓝色带是执行轨迹 `traj`；粉色、绿色和亮青蓝细线及同色的 `cost=...` 文字属于 `candidate_traj`。红色箭头为截图标注，用于对应开关、图例与候选线。

每帧先过滤坐标无效或有效点数不足 2 的候选，再按 cost 从低到高最多保留 3 条。cost 越低优先级越高，颜色和高度按当前帧的排名分配：

| 候选排名 | 颜色 | 线条不透明度 | 线条高度 z | cost 标签高度 z |
| --- | --- | --- | --- | --- |
| 第 1 条，最低 cost、最重要 | 粉色 `#FF66CC` | 80% | 1.5m | 1.65m |
| 第 2 条 | 绿色 `#4DE680` | 45% | 1.4m | 1.55m |
| 第 3 条 | 亮青蓝 `#80E5FF` | 40% | 1.3m | 1.45m |

**不透明度越小，线条越透明。** 两条低优先级候选更透明、位置更低，突出粉色主候选；第三条采用亮青蓝，提高深色背景下的可见性。

线宽为此前的 50%，在当前显示候选的有限最小、最大 cost 之间线性映射：最低 cost 为 `0.25m`，最高 cost 为 `0.11m`，中间 cost 使用两者之间的宽度；有限 cost 全部相同时使用 `0.25m`。

每条候选附带同色、完全不透明的 **14px** `cost=0.00` 标签，cost 保留两位小数，位于各自轨迹上方 `0.15m`。三条标签沿各自点列的 25% / 50% / 75% 位置错开，减少文字重叠。候选的 x/y 使用真实轨迹坐标；即使两条轨迹完全重合，仍分别保留 cost 标签。

候选线与 cost 文字共用 `candidate_traj` 开关，关闭后两者一起隐藏。

### fence 和图标判断

- `main_decision` 的停车 fence 按优先级读取 `estop.is_estop`、`reach_destination_stop`、`pull_over_hold_req`、`temporary_stop_request`；命中后生成红色 fence、`fence-main-stop.png`、`main-stop.png`、原因图标和文本。
- 变道图标读取 `lateral_shift_obstacle.direction`，再回退 `lane_change_status.turn_signal`、顶层 `turn_signal`；`lane_change_status.status` 为 `2/3` 或对应字符串时显示准备/变道文字，但不生成停车 fence。
- 障碍物决策字段名是源码中的 `obstalce_decision`。仅 `decision_type=1/2/4`（STOP/FOLLOW/OVERTAKE）且 `fence_point.x/y` 有限时画 `object_decision` fence；`3/5/0` 当前跳过。fence 尺寸约 `0.35×11.625×3m`，`OVERTAKE` 找到匹配障碍物且距离超过 `0.6m` 时才补关联虚线。
- object decision 使用稳定 ID 和约 `300ms` lifetime；短暂没有决策时会保留上一帧，不能把一帧缺失误判为永久清空。

## 看不到时排查

检查规划数组是否为空、规划坐标系是否存在 TF、轨迹子项是否被隐藏，以及主/从板切换后的 topic 是否仍指向当前板卡。

- **没有候选线或 cost**：确认 `/pnc/planning` 与 `candidate_traj` 都已打开；旧消息没有 `candidate_trajectory[]`，或候选有效 x/y 点不足 2 时不会生成候选。
- **只看到一两条线**：最多显示 cost 最低的 3 条；候选坐标相同或非常接近时线条会重合，可结合沿线错开的 cost 标签与图例辨认。
- **cost 显示 `N/A`**：消息未提供有限数值的 cost，该候选按低优先级排序。
- **与领航车轨迹对比时仍有遮挡**：候选使用固定展示高度。领航车轨迹在原始 z 上加 `1m`，原始 z 不为 0 时不保证低于候选；倾斜视角也可能让画面中的线条重叠，可调整视角或分别切换对应轨迹子图层核对。

## 技术备注

候选和执行轨迹都在 `vehicle` 坐标系使用当前 planning 消息的有效业务时间。领航车预测轨迹在原始点 z 上加 `1m`；当前候选固定层高以原始车体平面 z=0 为约定，因此最低候选仍比通常 z=`1m` 的领航车轨迹高 `0.3m`。候选数缩减或清空时同步删除线和标签。默认 cost 标签是屏幕固定 14px；将场景标签强制设为世界尺寸时使用 `0.26m` 的小字回退。
