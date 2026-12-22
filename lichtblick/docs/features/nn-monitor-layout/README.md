---
status: draft
owner: ebag
source_paths:
  - packages/suite-web/public/autodrive-layouts.json
  - packages/suite-base/src/panels/SensorFrequency/
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Grids.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/panels/index.ts
  - packages/suite-base/src/i18n/en/panels.ts
  - packages/suite-base/src/i18n/zh-CN/panels.ts
last_updated: 2026-09-14
---

# NN 传感器诊断布局

> 用户帮助文档：[nn-monitor-layout 使用说明](../../user-guide/layouts/nn-monitor-layout.md)

> 产品思考见 [design.md](design.md)

这个布局面向 NN 感知回放诊断，在同一个 Tab 中同时观察 3D 感知结果、传感器发布频率和前置长距 lidar 的原始时间戳。

## 架构图

```text
autodrive-layouts.json
  └─ Tab!main / NN Monitor
      ├─ 3D!nnMonitor3d
      │   ├─ NN objects / VLD lane lines / AVM points-only lane lines / OCC
      │   ├─ lidar / radar point data
      │   └─ grid + distance circles
      ├─ SensorFrequency!nnMonitorFrequency
      │   └─ message receiveTime → rolling Hz chart
      └─ RawMessages!nnMonitorLidarTimestamp
          └─ front lidar header.stamp
```

## 设计决策

| 决策            | 选择                                                    | 原因                                                   |
| --------------- | ------------------------------------------------------- | ------------------------------------------------------ |
| 频率数据来源    | 消息 `receiveTime`                                      | 反映实际消息到达/发布节奏，不依赖业务消息是否有 header |
| 频率 topic 集合 | 固定的 9 路 camera、3 路 lidar、5 路 radar topic 白名单 | 避免无关传感器 topic 让频率图过载                      |
| 频率计算        | 固定时间窗口滚动计算                                    | 能同时支持静态 bag 回放和实时连接                      |
| 前置 lidar 时间 | `header.stamp` 原始字段                                 | 保留传感器自身时间，不与接收时间混淆                   |
| 3D 布局         | 左侧 60%，右侧上下两块                                  | 保证 3D 有足够观察空间，同时可持续查看诊断数据         |

## 子文档

| 文档                   | 内容                              |
| ---------------------- | --------------------------------- |
| [design.md](design.md) | 使用场景、信息层级和已知限制      |
| [impl.md](impl.md)     | 面板数据流、默认 topic 和维护说明 |
