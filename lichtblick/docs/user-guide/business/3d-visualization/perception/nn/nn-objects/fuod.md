---
title: FUOD 目标
sidebar_topic: /perception/nn/fuod
order: 2
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
last_updated: 2026-09-23
---

# FUOD 目标（`/perception/nn/fuod`）

保持 `ego_model`，只打开 `/perception/nn/fuod`。图中 Topic、目标过滤、目标子图层和图例均已展开。

![FUOD 目标 Topic、过滤设置、3D 框和图例](../../../../../images/FUOD.png)

## 功能是什么

FUOD 是 NN Objects 的目标检测来源。`nnObjectsConverter` 读取 `objects[].box3d`，输出目标框、边框、航向和标签；FUOD 使用专用紫色/来源色和 `[FUOD]` 标签前缀。

## 入口与按钮位置

3D 面板 → Settings → Topics，搜索并打开 `/perception/nn/fuod`。展开 `box`、`edge`、`heading`、`label` 可分别控制显示；展开“目标过滤”可以按目标字段筛选。

### 配置目标过滤

1. 展开 Topic 下的“目标过滤”，开启“启用目标过滤”。
2. 在“字段”中选择目标数组里的数值字段，例如 `/perception/nn/fuod.objects[:].score`。
3. 选择比较方式 `>`、`>=`、`=`、`<=` 或 `<`，再填写比较值。例如 `score > 0.5` 只保留 score 大于 0.5 的目标。

路径中的 `objects[:]` 表示对每个目标检查一次该字段。可用 `[0]` 选数组中的单个元素，但通常筛选整帧目标应使用 `[:]`。字段路径结构和数组切片语法见[消息路径语法](../../../../panels/message-path-syntax)。字段选择器限定在当前 FUOD Topic 的消息内。

## 展示逻辑与“为什么看不到”排查

`center[0..2]`、`dimensions[0..2]`、`yaw` 分别决定框的位置、长宽高和旋转；`box3d.id` 缺失时回退对象数组下标；score 优先取 `box3d.score`，缺失时回退 `objects[].score`。标签还会根据消息版本和 `objects[].type` 解码目标类型，并显示平面距离。

过滤器在转换前执行，对 `objects[]` 中每个对象读取所选字段，再根据比较结果保留目标；被排除目标不会生成 box、edge、heading 或 label。过滤规则只比较所选字段，不会自动把标签使用的 `box3d.score` 回退到 `objects[].score`：需要哪一个字段就明确选择哪条路径，例如 `/perception/nn/fuod.objects[:].box3d.score` 或 `/perception/nn/fuod.objects[:].score`。每帧先清除旧图元再绘制当前结果，空数组或过滤后无目标时会清空旧图元。

过滤后没有目标时，确认过滤开关、字段路径、运算符和值；若字段在部分目标上缺失或不是数值，该目标不会通过比较。若不确定消息字段名，可先在 Raw Messages 查看 FUOD 原始消息，再通过字段选择器选取。

如果图例有 FUOD 但画布为空，先确认 `box`/`edge`/`label` namespace 和过滤开关；如果 Topic 没有消息，检查录包路径和 schema；如果目标位置异常，检查消息时间、`vehicle` frame 和 TF。

## 技术备注

FUOD 的颜色由 topic 名中 `fuod`、兼容拼写 `fond/foud` 的匹配规则决定；不能把同一 schema 的其他 topic 误认为 FUOD。
