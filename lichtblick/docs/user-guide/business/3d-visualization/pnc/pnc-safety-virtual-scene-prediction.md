---
title: 安全虚拟场景预测
sidebar_topic: /pnc/safety/virtual_scene/prediction
order: 43
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
  - packages/suite-web/public/autodrive-layouts.json
last_updated: 2026-09-20
---

# 安全虚拟场景预测（`/pnc/safety/virtual_scene/prediction`）

## 功能是什么

Safety 模块注入的虚拟障碍物使用与 `/perception/em/prediction` 完全一致的
`perception_em_msgs.msg.PredictionObstacles` 数据结构。3D 面板会显示障碍物框、边线、朝向箭头、标签和每个目标概率最高的一条预测轨迹；框和边线固定为醒目的黄色，便于危险场景测试时与普通感知预测区分。

## 入口与按钮位置

打开 3D 面板 → **Settings** → **Topics**，展开 `/pnc/safety/virtual_scene/prediction`。默认 Drive、Perception 和 PNC 布局已加入该 topic；`box`、`edge`、`heading` 和 `label` 默认开启，`prediction_trajectory` 默认关闭。

## 展示逻辑与“为什么看不到”排查

| namespace               | 内容                                               | 颜色/规则                                                    |
| ----------------------- | -------------------------------------------------- | ------------------------------------------------------------ |
| `box` / `edge`          | 虚拟预测障碍物当前包围盒                           | 动态和静态目标均为醒目黄色；填充透明度 0.7，边线不透明       |
| `heading`               | 根据 `theta` 绘制的朝向箭头                        | 与 EM prediction 一致的白色箭头                              |
| `label`                 | ID、来源、距离、速度、类型、尺寸、航向角和跟踪时长 | 与 EM prediction 一致                                        |
| `prediction_trajectory` | 概率最高的一条未来轨迹                             | 与 EM prediction 一致，按轨迹点速度渐变，线宽 0.6、alpha 0.6 |

如果 topic 列表没有该项，通常是当前数据源没有录制或没有发布它。topic 存在但画面为空时，检查 topic 是否可见、当前帧是否有 `prediction_obstacle[]`、`showDebugObstacles` 是否过滤了目标，以及消息 frame 到 3D Display frame 的 TF 是否存在。框或标签可见但轨迹不可见时，检查最高概率轨迹是否至少包含两个有效 `trajectory` 点，并确认 `prediction_trajectory` namespace 已打开。

## 技术备注

该 topic 在现有 `PredictionObstacles` schema converter 内按精确 `event.topic` 分支处理，不注册第二个同 schema converter，也不维护跨 topic 状态。每帧输出 `DELETEALL` 后再输出当前快照，时间、`vehicle` 坐标系、标签字段、最高概率轨迹选择和 `showDebugObstacles` 行为均复用 EM prediction。

图例提供独立的“Safety Virtual Prediction”条目，并说明框/边线为黄色、轨迹保留速度渐变。

对应的开发实现见仓库中的 `docs/features/perception-3d-visualization/` feature 文档。
