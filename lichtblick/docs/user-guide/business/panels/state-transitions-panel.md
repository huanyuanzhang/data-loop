---
order: 10
title: State Transitions
description: 使用 State Transitions 面板查看离散值随时间的变化。
keywords:
  [
    state transitions,
    discrete values,
    timeline,
    bool,
    string,
    integer,
    enum,
    ros,
    message path,
    plot,
    series,
  ]
---

# State Transitions 面板

State Transitions 面板用于跟踪录制数据中离散值随时间的变化。它会为每条配置的 series 绘制一条水平时间线，并突出显示值发生变化的时间点，便于观察状态切换及其与其他事件的关系。

使用[消息路径语法](./message-path-syntax)配置 series。支持的值类型包括 `bool`、`string` 以及所有整数类型（`int8` 到 `uint64`）。

![State Transitions 面板](./images/state-transitions.png)

:::note
如果 ROS Message 定义中包含常量，它们会显示为对应 enum 值旁边的标签。每个 Message 定义只应定义一组 enum 常量；如果值重叠，Lichtblick 无法判断应该使用哪个常量名称。
:::

## 设置

点击面板工具栏中的齿轮图标打开设置，也可以先选中面板，让设置显示在侧边栏中。

![State Transitions 设置](./images/state-transitions-settings.png)

### 常规

| 字段                  | 说明                                       |
| --------------------- | ------------------------------------------ |
| Sync with other plots | 将平移和缩放操作同步到所有 Plot 类型面板。 |
| Show points           | 在每条状态变化 Message 的位置绘制标记。    |

### X 轴

| 字段            | 说明                               |
| --------------- | ---------------------------------- |
| Axis label      | 显示在时间轴下方的自定义文本。     |
| Max             | 可见时间范围的上边界。             |
| Min             | 可见时间范围的下边界。             |
| Range (seconds) | 可见时间窗口的持续时间，单位为秒。 |

### Series

可以同时添加多条 series，监视不同的离散值。点击 **Add series** 添加并配置新的 series。

| 字段         | 说明                                                               |
| ------------ | ------------------------------------------------------------------ |
| Message path | 要绘制的离散值字段的路径。                                         |
| Label        | 该 series 在面板图例中显示的自定义名称。                           |
| Timestamp    | 设置时间轴上的消息排序方式：**Receive Time** 或 **Header Stamp**。 |

## 控制与快捷键

### 平移和缩放

拖动图表任意位置，可以平移可见时间范围。

使用滚轮或触控板手势，可以沿时间轴放大或缩小。

按 `r` 或双击图表区域，可以恢复默认视图。

### 垂直滚动

当所有 series 无法同时放入视口时，使用面板右侧的滚动条垂直滚动查看。

### 点击跳转

将鼠标移动到图表上，可以查看指定时刻的状态值；提示框会显示当前值，垂直黄色指示线会标记时间位置，Playback 时间轴上也会出现对应标记。点击图表任意位置，可以将 Playback 跳转到该时间点。

:::note
此功能需要录制数据，实时连接不可用。
:::
