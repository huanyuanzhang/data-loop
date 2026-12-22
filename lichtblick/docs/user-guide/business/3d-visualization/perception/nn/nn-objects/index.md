---
title: NN Objects 目标
sidebar_topic: /perception/nn/lod · /perception/nn/fuod · /perception/nn/fu25d
order: 32
---

# NN Objects 目标总览

NN Objects 按真实来源拆成三个子项： [LOD](./lod)、[FUOD](./fuod)、[FU25D](./fu25d)。三者共用 `nnObjectsConverter` 的几何逻辑，但来源颜色、标签前缀和实际 topic 不同。

![NN Objects 来源拆分说明](../../../../../images/three-dee-scene.png)

## 数据组成与渲染规则

`nnObjectsConverter` 从 `objects[].box3d` 读取中心、尺寸、yaw、ID 和 score，生成半透明 3D 框、边线、航向箭头及包含距离、置信度和类型的标签。具体字段、过滤器和截图分别记录在下面三个来源页面中。

- [LOD 目标](./lod)
- [FUOD 目标](./fuod)
- [FU25D 目标](./fu25d)

## 看不到时排查

检查对象数组和 `box3d` 字段、过滤配置、namespace 显隐、消息时间及 TF。
