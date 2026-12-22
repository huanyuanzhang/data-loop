# Schema Type 展示 — 产品思考

> 技术实现见 [handover/schema-type-display.md](../handover/schema-type-display.md)

## 解决了什么问题

在 Settings 面板的 Topics 列表中，用户只能看到 topic 名（如 `/data_interface/sensor/front_long_lidar/pointcloud`），但不知道这个 topic 的数据类型是什么（`sensor_msgs.msg.PointCloud2`）。当多个 topic 行为相似但 schema 不同时，排查配置问题需要切换到 Topics 标签页查看 schemaName，操作断裂。

在 topic 节点下直接展示 schema type，用户展开即见，不需要切换视图。

## 为什么这样设计

**放在节点上而非独立字段**：schema name 是 topic 节点的元信息，不应作为可编辑 field 混在配置项中。`type` 和 `label` 同属"节点标识"层，展示方式为 label 下方的 caption 辅助文本。

**默认关闭**：这个信息对熟悉项目的人有噪音——他们已经知道 topic 的 schema。作为"实验性功能"打开，让用户自己选择是否需要。

**展开才显示**：折叠状态下仅展示 topic 名保持列表简洁。type 信息在需要时才出现（展开查看配置时顺便看到 schema）。

**非侵入式**：`type?: string` 是可选的，所有现有节点不填 `type` 就不会有额外展示，不影响其他面板或自定义 settings tree。

## 局限与改进方向

1. **仅覆盖 3D 面板**：type 数据只在 `ThreeDeeRender` 的 renderable 构建处填充。其他面板（Gauge、Teleop、Indicator 等）或扩展面板的 settings tree 不会自动有 type 展示，需各自填充。

2. **没有从 settings tree 构建层自动注入**：理想情况下 `buildSettingsTree`（`PanelSettings/settingsTree.ts`）可以在合并 topic 配置时自动注入 schemaName，但 `topicToSchemaNameMap` 的查找依赖 message pipeline state，且各 renderable 构建 node 时路径和结构不统一，自动注入会引入耦合。

3. **中文翻译缺失**：当前仅英文。如需要，在 `i18n/zh/` 目录下创建对应翻译文件即可。

4. **未来可扩展到其他节点层级**：`type` 字段不限 topic 节点使用，任何 `SettingsTreeNode` 都可以填充，比如 Transforms 节点标记 frame_id 的来源类型。

5. **可能替代部分 icon 使用**：部分 renderable 用 `icon` 来区分数据类型（如 PoseArrays 通过 `topicIsConvertibleToSchema` 动态选择 `Timeline` vs `Flag`），schema type 文字展示可以替代或补充这种区分方式。