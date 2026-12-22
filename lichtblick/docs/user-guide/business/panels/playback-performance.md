---
title: Playback 性能面板
---

# Playback 性能面板

## 功能概览

Playback 性能面板实时显示当前回放会话的性能指标，并在滑动时间窗口内展示以下四类数据：

- Playback 相对实时速度（× realtime）；
- 帧率（fps）；
- Bag 帧时长（ms bag frame）；
- 带宽使用量（Mbps）。

这些指标可以帮助排查回放卡顿、速度异常和数据吞吐问题。

![Playback 性能面板](./images/playback-performance-panel.png)

## 功能特点

- Playback 状态变化时实时更新；
- 使用 Sparkline 图展示过去 5 秒内各指标的变化；
- 使用平均值平滑显示，便于观察趋势；
- 与现有 Lichtblick UI 集成，面板紧凑且支持交互。

## 指标说明

| 指标           | 说明                                      | 单位      | 最大显示值 |
| -------------- | ----------------------------------------- | --------- | ---------- |
| `× realtime`   | Player 时间推进速度与墙上时钟时间的比值。 | 倍率      | `1.6`      |
| `fps`          | 根据渲染间隔估算的 Playback 帧率。        | 帧/秒     | `30`       |
| `ms bag frame` | 每个渲染帧推进的 Player 时间长度。        | 毫秒      | `300`      |
| `Mbps`         | Playback 期间的输入数据速率。             | 兆比特/秒 | `100`      |

> **注意**：`MaxDisplayedValue` 只影响 Sparkline 的纵轴范围。数值超过显示上限时仍会计算并显示，但会在 Sparkline 视图中被裁剪；它不会限制实际数据，也不会强制设置上限。
