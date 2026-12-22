---
title: 面板功能总览
description: 使用 Lichtblick Panels 在 Layout 中可视化和交互操作机器人数据。
keywords: [Panels, Layout, Topic, Message Path, Visualization]
order: 0
---

# 面板功能总览

![面板设置与 Topics 列表](../../images/panel-settings.png)

所有面板的**统一入口**：点击 AppBar 上 Logo 右侧的「添加面板」按钮，在列表中选择面板（列表支持搜索，面板名以当前界面语言显示）。

本分区覆盖自研面板及当前业务布局中常用的标准面板；各面板的入口、设置和排查方式以对应页面为准。

## 面板是什么

Panel 是一个模块化、可配置的可视化界面。面板位于当前 Layout 中，可以订阅 Topic 或 Message Path，并将消息渲染为图像、曲线、地图、3D 场景或结构化消息视图。面板的位置、大小、订阅关系和设置会随 Layout 保存。

![搜索面板](../../images/search-panels.png)

## 添加与配置面板

1. 点击 AppBar 上 Logo 右侧的**添加面板**按钮。
2. 在面板列表中搜索或选择需要的 Panel；面板名称会按照当前应用语言显示。
3. 将面板拖入 Layout，或在已有面板顶部栏中调整位置和大小。
4. 点击面板顶部栏的**三点菜单**，执行拆分面板、修改面板类型等操作。
5. 点击面板顶部栏的**齿轮图标**，在左侧设置树中修改该面板配置。

选中面板后，面板周围会显示彩色边框，便于确认当前正在编辑哪一个面板。

![选中的面板](../../images/selected-panel.png)

## Topic 与 Message Path

面板设置侧栏可以筛选当前 Data Source 中的 Topics。将 Topic 或 Message Path 拖入支持的面板，即可快速完成数据绑定。

![搜索话题](../../images/search-for-topics.png)

常见的绑定方式如下：

- **Raw Messages** 和 **Table**：查看 Topic 的详细 Message。
- **Image**：显示图像 Topic。
- **Plot** 和 **State Transitions**：绑定包含图形数据的 Message Path。
- **3D**：在 Topics 设置中控制 Topic 显隐，并按图层支持的配置调整颜色、线宽、透明度和标签。

![拖放话题](../../images/drag-and-drop-topics.png)

选择多个消息路径时，按住 `Shift` 选择一个范围；在 Windows/Linux 上按住 `Ctrl`、在 macOS 上按住 `Cmd` 可选择不连续的项目。

## 选择面板时的排查顺序

- **面板列表搜不到**：先确认当前构建和运行平台是否提供该面板；部分车端诊断、数据采集或 H.265 能力只在特定平台注册。
- **面板已添加但没有内容**：确认数据源已连接、播放位置位于消息时间范围内，并检查 Topic 是否存在且已绑定。
- **Topic 拖不进去**：当前面板可能不支持该消息类型或 Message Path 类型；改用 Raw Messages 查看实际字段结构，再选择可用字段。
- **设置项找不到**：先选中正确的面板，再点击其齿轮图标；不同 Panel 的设置树内容不同。
- **内容显示一段时间后消失**：检查消息是否断更、时间基准是否正确以及对应面板的过期策略。

| 面板                     | 用途                            | 文档                                        |
| ------------------------ | ------------------------------- | ------------------------------------------- |
| 百度地图（BMap）         | 国内可用地图，渲染车辆定位轨迹  | [百度地图面板](./baidumap)                  |
| 车辆诊断（StatusPanel）  | 车端诊断汇总项状态一览          | [车辆诊断面板](./vehicle-diagnostics)       |
| 数据采集调试             | 录制/采集状态表与触发控制       | [数据采集调试面板](./data-collection-debug) |
| DynamicCharts            | 按消息内 chart 数组自动生成多图 | [动态图表面板](./dynamic-charts)            |
| 原始消息（Raw Messages） | 查看单 topic 原始消息           | [原始消息面板与大消息性能](./raw-messages)  |
| H.265 视频               | 车端摄像头 HEVC 视频播放        | [H.265 视频解码](./h265-video)              |
| Settings 树 schema 展示  | 在设置树中显示 topic 类型       | [Schema Type 展示](./schema-type-display)   |

:::tip 面板加了但没内容？
每个面板文档都有"为什么看不到"一节；跨面板的通用排查见[常见问题排查](../troubleshooting)。
:::
