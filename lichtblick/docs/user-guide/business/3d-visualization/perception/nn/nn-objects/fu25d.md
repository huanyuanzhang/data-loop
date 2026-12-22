---
title: FU25D 目标
sidebar_topic: /perception/nn/fu25d
order: 3
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
last_updated: 2026-09-23
---

# FU25D 目标（`/perception/nn/fu25d`）

保持 `ego_model`，只打开 `/perception/nn/fu25d`。图中 Topic、目标过滤、`box/edge/heading/label` 子图层和图例均已展开。

![FU25D 目标 Topic、过滤设置、3D 框和图例](../../../../../images/FU25D.png)

## 功能是什么

FU25D 是 NN Objects 的独立来源 topic，使用同一个 `nnObjectsConverter`，但通过 topic 路径使用 FU25D 专用颜色和标签前缀，方便与 LOD/FUOD 同时排查时区分来源。

## 入口与按钮位置

3D 面板 → Settings → Topics，搜索并打开 `/perception/nn/fu25d`。展开目标节点后可单独开关 `box`、`edge`、`heading`、`label`；展开“目标过滤”可配置按字段筛选目标。

### 配置目标过滤

1. 展开 Topic 下的“目标过滤”，开启“启用目标过滤”。
2. 在“字段”中选择 `objects[]` 目标上的数值字段，例如 `/perception/nn/fu25d.objects[:].score`。
3. 选择比较方式 `>`、`>=`、`=`、`<=` 或 `<`，再填写比较值。例如 `score >= 0.5` 会保留 score 不低于 0.5 的目标。

`objects[:]` 表示对每个目标分别执行比较；`[0]` 则只选数组中的第一个目标。筛选整帧对象时通常用 `[:]`。字段路径结构和数组切片语法见[消息路径语法](../../../../panels/message-path-syntax)。字段选择器限定在当前 FU25D Topic 的消息树中。

## 展示逻辑与“为什么看不到”排查

| 字段/条件                                     | 输出 namespace | 渲染规则                                           |
| --------------------------------------------- | -------------- | -------------------------------------------------- |
| `objects[].box3d.center`、`dimensions`、`yaw` | `box`          | FU25D 来源色半透明 CUBE                            |
| `objects[].box3d.center`、尺寸、yaw           | `edge`         | 来源色边框；关闭 `box` 后仍可单独看到              |
| yaw 与框长                                    | `heading`      | 从框前方绘制航向箭头                               |
| id、score、type、距离                         | `label`        | `[FU25D]#id`、置信度和类型文字                     |
| 过滤器开启                                    | 全部 namespace | 按用户选定的字段路径和比较值，在 marker 创建前筛选 |

过滤器逐个读取 `objects[]` 中的所选字段。例如 `/perception/nn/fu25d.objects[:].box3d.score` 按框置信度筛选，`/perception/nn/fu25d.objects[:].score` 按对象置信度筛选；过滤器严格比较指定路径，不会自动在两者间回退。字段缺失或不是数值时，该对象比较失败。每条消息清除旧图元后重画当前结果；对象数组为空、过滤后为空或 `box3d` 字段缺失时，不显示目标。若过滤后不见目标，检查开关、字段路径、运算符和值；可先在 Raw Messages 查看 FU25D 原始消息，再用字段选择器选择真实存在的字段。Topic 可见但位置不对时，检查 `header` 的时间/frame 和当前 3D 坐标系；图例中 FU25D 颜色与框颜色不一致时，确认实际打开的是 `/perception/nn/fu25d` 而不是同 schema 的其他 topic。

## 技术备注

FU25D 与 LOD/FUOD 的几何字段相同，差异只在来源分派、颜色和标签前缀；通用目标过滤控件限制在当前 topic 的消息树内。
