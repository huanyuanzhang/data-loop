---
title: Plot
---

# Plot 面板

Plot 面板用于可视化和控制数据曲线，可以查看、修改和导出数据集或模型结果的图形表示。

![Plot 面板](./images/plot-panel.png)

## 设置

### 常规

| 字段                  | 说明                           |
| --------------------- | ------------------------------ |
| Sync with other plots | 将时间轴与其他 Plot 面板同步。 |

### 图例

| 字段           | 说明                                                                                           |
| -------------- | ---------------------------------------------------------------------------------------------- |
| Display Legend | 使用 Plot 左上角的图标显示或隐藏图例。                                                         |
| Position       | 设置图例相对于 Plot 的位置：**Floating** 浮动、**Left** 左侧、**Top** 顶部或 **Hidden** 隐藏。 |
| Show Values    | 在图例中显示每条 series 当前的 y 轴值。                                                        |

![Plot 面板标签](./images/plot-values-labels.png)

Plot series 图例。

### Y 轴

| 字段        | 说明                          |
| ----------- | ----------------------------- |
| Show labels | 设置是否在 y 轴附近显示数值。 |
| Min         | y 轴最小值。                  |
| Max         | y 轴最大值。                  |

### X 轴

| 字段            | 说明                                                                     |
| --------------- | ------------------------------------------------------------------------ |
| Default Value   | 设置 x 轴默认值，也可以为每条 series 单独设置。                          |
| Show labels     | 设置是否显示 x 轴数值。                                                  |
| Min             | x 轴最小值。                                                             |
| Max             | x 轴最大值。                                                             |
| Range (seconds) | 对于时间序列数据，设置当前 Playback 位置之后要显示的时间范围，单位为秒。 |

### Series

| 字段         | 说明                                                                                                                                                                   |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Message path | 包含该 series x 轴值的 message path。设置后会覆盖默认 x 轴值。                                                                                                         |
| Label        | 为该 series 设置显示名称。                                                                                                                                             |
| Color        | 该 series 使用的颜色。                                                                                                                                                 |
| Line size    | 连接数据点的线宽。                                                                                                                                                     |
| Show lines   | 是否显示连接数据点的线，默认启用。                                                                                                                                     |
| Timestamp    | 设置时间序列的消息排序时间：**Receive time** 或 **Header stamp**。前者表示 Lichtblick 收到 Message 的时间，后者表示 ROS Message 中 `header.stamp` 的 `sec` 和 `nsec`。 |

要删除某条 series，点击该 series 旁边的 `x`。

![Plot 面板 series](./images/plot-panel-series.png)

在输入框中使用 message path 选择要绘制的数据时，Lichtblick 会根据当前可用 Topic 提供自动补全建议。

将鼠标悬停在 Plot 上可以查看提示框中的详细信息。图表中会出现垂直线，Playback 时间轴上也会出现黄色标记。点击图表可以将 Playback 跳转到对应时间点。

## 下载 CSV 数据

右键点击 Plot，可以选择将当前绘制的数据下载为 `.csv` 文件。
