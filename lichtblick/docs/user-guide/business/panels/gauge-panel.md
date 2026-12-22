---
title: Gauge 面板
---

# Gauge 面板

Gauge 面板可以将 Topic 中的数值型 [message path](./message-path-syntax) 显示为可配置的仪表盘，适合监控速度、温度、电池电量等单个数值。

![Gauge 面板](./images/gauge-panel.png)

## 设置

### 常规

| 字段           | 说明                                                      |
| -------------- | --------------------------------------------------------- |
| Message path   | 包含数值的 message path，也可以是能够转换为数值的字符串。 |
| Min            | 仪表盘最小值。                                            |
| Max            | 仪表盘最大值。                                            |
| Color mode     | 设置应用到仪表盘的渐变方式。                              |
| Color map      | 选择预设渐变：`Red to green`、`Rainbow` 或 `Turbo`。      |
| Reverse Colors | 反转仪表盘颜色。                                          |
