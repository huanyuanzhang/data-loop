---
order: 2
title: 核心概念与工作原理
description: 了解 Lichtblick 如何从 Data Source 接收 Message，并通过 Playback、Panels、Layouts 和 Extensions 完成分析工作流。
keywords:
  [Lichtblick, Data Source, Topic, Message, Message Schema, Playback, Panels, Layouts, Extensions]
---

# 核心概念与工作原理

Lichtblick 是一个面向机器人数据的可视化和调试应用。它的核心工作流是：连接 **Data Source**，读取按时间组织的 **Message**，再通过可配置的 **Panels** 和 **Layouts** 分析数据。

本文沿用机器人生态和 Foxglove 文档中的英文术语。首次出现时给出中文解释，之后保留英文名称，以便你能直接对应应用界面、ROS 概念和 API。

## 数据模型

| 术语               | 含义                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| **Data Source**    | 数据来源，例如本地 `.mcap` 或 `.bag` 文件、远程文件、Foxglove WebSocket、Rosbridge 或原生 ROS 1 连接。 |
| **Topic**          | Data Source 中按名称组织的消息通道，例如 `/camera/image_raw`。                                         |
| **Message**        | Topic 在某一时刻产生的一条数据记录。                                                                   |
| **Message Schema** | Message 的结构定义，说明字段、类型和嵌套关系。它让 Panel 可以正确解释不同编码中的数据。                |
| **Message Path**   | 用于引用 Topic 内字段的表达式，例如 `/imu.angular_velocity.z`。                                        |

连接 Data Source 后，Lichtblick 会发现可用 Topics、它们的 Message Schemas 和时间范围。你可以在[数据接入](./data-connectivity/)中选择接入方式，在[消息架构](./message-schemas/introduction)中查看支持的格式。

## 时间与 Playback

对于录制数据，**Playback** 按 `log time` 顺序将 Message 交付给 Panels、用户脚本和范围订阅。`log time` 是跨数据格式保持一致的默认时间基准；`header.stamp`、发布时刻等其他时间字段可以用于特定 Panel，但混用时必须使用同一参考时间（epoch）。

当你跳转到某个时间点时，并非所有已订阅 Topic 都恰好拥有该时刻的 Message。Lichtblick 会执行 **lookback**：为每个已订阅 Topic 查找最近一条 Message，使 Layout 在任意跳转位置仍能展示有效状态。地图、静态变换等低频数据尤其依赖这种行为。

大数据集会按需缓冲和预加载。需要全局时间范围的 Panel（例如 Plot 和 Map）可以请求范围数据；主要显示最新消息的 Panel 也可以使用预加载数据，例如 3D Panel 使用 transform 数据定位场景对象。

更多细节参阅[回放与时间轴](./playback-and-timeline/)。

## Panels 与 Layouts

**Panel** 是模块化、可配置的可视化界面。每个 Panel 订阅所需的 Topics，并根据自身设置将 Message 渲染为图像、曲线、地图、3D 场景或结构化消息视图。

**Layout** 是一组 Panel 及其位置、大小和设置的组合。它将同一调试任务所需的视图保存为可复用工作区。Panel 的设置也称为 **panel state**，以 JSON 对象保存；导入或导出单个 Panel 的设置不会替换整个 Layout。

打开 **Add panel** 菜单添加 Panel，使用 Panel 顶栏的齿轮图标编辑设置。可以把 Topic 或 Message Path 拖放到支持的 Panel 中，快速建立可视化。

参阅[面板功能](./panels/)和[布局管理](./layouts/)。

## Extensions

当内置能力不能满足需求时，使用 **Extensions** 扩展应用：

- **Custom Panel**：创建新的 Panel 类型和交互界面。
- **Message Converter**：将自定义 Message Schema 映射到已知 Schema，供内置 Panel 使用。
- **Topic Alias**：为现有 Topic 暴露更简洁或标准化的名称，而不修改 Data Source。
- **Custom Camera Model**：为 Image Panel 提供专用的畸变或投影模型。

Extensions 通过 `ExtensionContext` 注册这些能力。它们不改变原始文件中的 Message，而是在读取和可视化阶段添加适配层。

参阅[扩展与 AI 控制](./extensions/)。

## 参考资料

本页的概念模型与时间语义参考了 Foxglove 官方文档；Lichtblick 的具体支持范围仍以本项目文档和应用版本为准。

- [Foxglove Visualization](https://docs.foxglove.dev/docs/visualization/)
- [Foxglove Panels](https://docs.foxglove.dev/docs/visualization/panels)
- [Foxglove Playback](https://docs.foxglove.dev/docs/visualization/playback)
- [Foxglove Live connections](https://docs.foxglove.dev/docs/visualization/connecting/live)
