---
title: LOD 目标
sidebar_topic: /perception/nn/lod
order: 1
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
last_updated: 2026-09-23
---

# LOD 目标（`/perception/nn/lod`）

保持 `ego_model`，只打开 `/perception/nn/lod`。图中 Topic、目标过滤、`box/edge/heading/label` 子图层和图例均已展开。

![LOD 目标 Topic、过滤设置、3D 框和图例](../../../../../images/LOD.png)

## 功能是什么

LOD 是 NN Objects 的一个来源 topic。它使用 `nnObjectsConverter` 将 `objects[].box3d` 转换为 3D 目标框，并使用 LOD 专用青色区分其他 NN 来源。

## 入口与按钮位置

3D 面板 → Settings → Topics，搜索并打开 `/perception/nn/lod`。展开后可以分别控制 `box`、`edge`、`heading`、`label`；展开“目标过滤”可配置按字段筛选目标。

### 配置目标过滤

1. 展开 Topic 下的“目标过滤”，开启“启用目标过滤”。
2. 在“字段”中选择 `objects[]` 目标上的数值字段，例如 `/perception/nn/lod.objects[:].score`。
3. 选择比较方式 `>`、`>=`、`=`、`<=` 或 `<`，再填写比较值。例如设置 `score > 0` 会排除 score 为 0 的目标。

`objects[:]` 表示对每个目标分别执行比较；`[0]` 则只选数组中的第一个目标。筛选整帧对象时通常用 `[:]`。字段路径结构和数组切片语法见[消息路径语法](../../../../panels/message-path-syntax)。字段选择器限定在当前 LOD Topic 的消息树中。

## 展示逻辑与“为什么看不到”排查

| 输入字段/条件                                 | 输出         | 规则                                         |
| --------------------------------------------- | ------------ | -------------------------------------------- |
| `objects[].box3d.center`、`dimensions`、`yaw` | `box`        | 生成 LOD 青色半透明 3D 框                    |
| 同上                                          | `edge`       | 生成青色边框，独立于 `box` 显隐              |
| `yaw`、`center`、`dimensions`                 | `heading`    | 从目标车头方向生成方向箭头                   |
| `box3d.id`、`box3d.score`、`objects[].type`   | `label`      | 显示距离、置信度、目标类型和 `#id`           |
| `objectFilter.enabled=true`                   | 全部目标图元 | 在生成前按用户选择的字段路径和比较值过滤目标 |

LOD 的来源颜色为青色，标签使用 `[LOD]` 前缀；每帧先清除旧图元再重建当前对象。过滤逐个读取 `objects[]` 中所选字段；例如字段选为 `/perception/nn/lod.objects[:].box3d.score` 时按框置信度比较，选为 `/perception/nn/lod.objects[:].score` 时按对象置信度比较。过滤器严格使用选定路径，不会自动在这两个字段间回退；字段缺失或不是数值时，该对象比较失败。对象数组为空、过滤结果为空或 `box3d` 未提供有效内容时，画布没有目标是预期结果。若过滤后不见目标，检查开关、字段、比较方式和值；如果字段名不确定，可先在 Raw Messages 查看 LOD 消息，再用字段选择器选取。Topic 有消息但整体不见时再检查 namespace、消息时间和 TF。

## 技术备注

LOD、FUOD、FU25D 共用 converter，但颜色和标签前缀由完整 topic 路径分派，不能只依据 schema 名称判断来源。
