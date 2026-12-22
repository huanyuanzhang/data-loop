---
title: NN 传感器诊断布局
feature_id: nn-monitor-layout
order: 3
source_paths:
  - packages/suite-base/src/panels/SensorFrequency/
  - packages/suite-web/public/autodrive-layouts.json
ai:
  capabilities:
    - topic.list
---

# NN 传感器诊断布局

![NN 诊断布局中的多图表视图](../../images/dynamic-charts.png)

## 功能是什么

面向 NN 感知回放的诊断 Tab：同一个 Tab 里同时看 **3D 感知结果（NN 专用配置）**、**传感器发布频率图** 和 **前置长距 LiDAR 原始时间戳**，用于回答"这帧感知不对，是不是某个传感器掉频/时间异常"。

## 入口与按钮位置

- 默认布局（[自动驾驶预设布局](./autodrive-layouts)）中的 **NN Monitor** Tab。
- 三个成员面板：
  1. **3D（NN 视角）**：NN objects / VLD 车道线 / AVM 仅点车道线 / OCC + lidar/radar 点 + Grid 距离圆；
  2. **SensorFrequency**：以消息 `receiveTime` 计算的滚动 Hz 曲线；
  3. **Raw Messages**：锁定前置长距 LiDAR 的 `header.stamp`。

## 展示逻辑与"为什么看不到"排查

1. **频率图某路一直是 0 Hz**：该传感器 topic 没录制或断流；频率统计按白名单固定 9 路 camera、3 路 lidar、5 路 radar，缺 topic 就是 0。
2. **频率数值与车端文档标称不符**：面板显示的是**消息到达节奏**（receiveTime），网络延迟与合并发送都会影响读数。
3. **静止回放下频率仍在掉**：正常——静态文件按索引时间计，不代表实时丢帧。
4. **看不到 OCC / 特定图层**：NN Tab 的 3D 面板是独立配置，图层显隐在本面板设置里调，不随其他 Tab 的 3D 面板。

## 技术备注

- 频率算法：固定时间窗滚动计算（`panels/SensorFrequency/`），不依赖业务消息是否有 header。
- 布局定义位置同默认布局 JSON；功能文档：`docs/features/nn-monitor-layout/`
