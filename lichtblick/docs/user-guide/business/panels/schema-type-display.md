---
title: Schema Type 展示
feature_id: schema-type-display
order: 6
source_paths:
  - packages/suite-base/src/components/SettingsTreeEditor/
  - packages/suite-base/src/AppSetting.ts
ai:
  capabilities:
    - topic.list
    - topic.schema
---

# Schema Type 展示

![面板设置树示例](../../images/panel-settings.png)

## 功能是什么

在 3D 等面板设置树（Settings 面板）的 Topics 列表里，直接显示每个 topic 的数据类型名（如 `sensor_msgs/PointCloud2`），不用再切视图或打开原始消息去猜类型。

## 入口与按钮位置

1. 打开实验性开关：右上角设置图标 → **实验性功能（Experimental features）** → 勾选 **在设置树中显示 Schema 类型**（默认关闭）。
2. 打开后，进入任一面板设置 → **Topics** 分组 → **展开**某个 topic 节点，类型名以小字显示在节点下方。

## 展示逻辑与"为什么看不到"排查

1. **完全看不到类型**：实验性开关没打开——该功能默认关闭。
2. **开关已开仍看不到**：节点处于折叠状态，只有**展开** topic 节点才显示类型（避免长列表杂乱）。
3. **某个 topic 没有类型**：该 renderable/面板未在设置树节点上填充 schema 信息（数据链路 `topic.schemaName` 只在 3D renderable 层提供），非 3D 面板的 Topics 列表可能不显示。

## 技术备注

- 双条件渲染：`showSchemaType && open`；开关持久化在 AppConfiguration 的 `AppSetting.SHOW_SCHEMA_TYPE_NAME`。
- 类型字段挂在 `SettingsTreeNode.type`（节点元信息，与 label/icon 同级）。
- 可见性"眼睛"按钮常驻显示，不依赖 hover。
- 功能文档：`docs/features/schema-type-display/`
