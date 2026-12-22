---
title: 智驾版本提示
feature_id: autonomy-version-indicator
order: 3
source_paths:
  - packages/suite-base/src/components/AppBar/AutonomyVersion.tsx
ai:
  capabilities:
    - topic.list
    - topic.sample
---

# 智驾版本提示

![当前页面 AppBar 中智驾版本绿色文字标注](../../images/business-layout-overview-annotated.png)

## 功能是什么

AppBar 上以高对比亮红色粗体实时显示**当前车端智驾软件版本**，方便核对"看的这份数据是哪版软件跑出来的"。与旁边的 dviz 构建版本对照，可同时确认车端与工具端版本。

## 入口与按钮位置

- 位置：AppBar 中部偏右，"dviz 版本"左侧，标签为「智驾版本」。
- 默认显示，无需开启；不需要任何操作，订阅自动建立。

## 展示逻辑与"为什么看不到"排查

版本值显示为 `--`（占位）时，按顺序排查：

1. **未连接数据源**：版本来自数据流中的 `/app_version` 消息，没连数据必然为空。
2. **板卡模式不匹配**：主板模式读 `/app_version`，从板模式读 `/slave/app_version`；切到「从」但该录制没有从板版本 topic 时显示 `--`。
3. **消息没带有效内容**：取 `data` 字段第一个 `_` 之前的部分（如 `V2.6.1-26W33-RD_E1801_3731` → `V2.6.1-26W33-RD`）；`data` 为空则显示 `--`。
4. **回放位置在版本消息之前**：消息未播到时同样为空，拖动时间轴到有消息的区间。

:::note
本组件只做轻量 partial 订阅（仅 `data` 字段），不预加载历史，因此打开大文件时不会有额外内存负担。
:::

## 技术备注

- 数据链路：活动板 `app_version` → MessagePipeline（`app-bar-autonomy-version` 订阅者）→ `AutonomyVersion.tsx` 解析展示。
- 板卡 topic 路由与主从模式共享同一套映射，见[主从板可视化](../3d-visualization/common/multi-board)。
- 功能文档：`docs/features/autonomy-version-indicator/`
