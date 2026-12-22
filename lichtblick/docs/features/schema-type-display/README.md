---
status: done
owner: dw
source_paths:
  - packages/suite-base/src/components/SettingsTreeEditor/NodeEditor.tsx
  - packages/suite-base/src/components/SettingsTreeEditor/NodeEditor.style.ts
  - packages/suite-base/src/components/ExperimentalFeatureSettings.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/
last_updated: 2026-08-20
---

# Settings Tree Schema Type 展示

> 用户帮助文档：[schema-type-display 使用说明](../../user-guide/panels/schema-type-display.md)

在 Settings 面板的 Topics 列表中，用户只能看到 topic 名，但不知道数据类型是什么（`sensor_msgs.msg.PointCloud2`）。通过在 topic 节点下展示 schema type，展开即见，不需要切换视图。

> 产品思考见 [design.md](./design.md)

## 架构

```
SettingsTreeNode
  └─ type?: string                    ← 新增字段，schema 名称
       │
       ▼
  NodeEditorComponent
  └─ showSchemaType && open           ← 展开 + 开关双条件
       │  ↑
       │  useAppConfigurationValue<boolean>(
       │    AppSetting.SHOW_SCHEMA_TYPE_NAME)
       │
       ▼
  渲染 <Typography variant="caption">
        {settings.type}
       </Typography>
```

## 设计决策

| 决策 | 说明 |
|---|---|
| `type` 放在 `SettingsTreeNode` 而非 `SettingsTreeField` | type 是节点的元信息，与 label/icon 同级，不归属单个 field |
| 默认关闭 | 大量 topic 时显示会杂乱，作为实验性功能打开 |
| 展开才显示 | 折叠状态下仅看 topic 名就够，展开时需要确认 schema |
| 可见性按钮常驻 | 显示和隐藏状态都直接展示眼睛按钮，不依赖鼠标悬停，保证操作入口可发现 |
| 数据在 renderable 层填充 | `topic.schemaName` 在各 renderable 的 `settingsNodes()` 中可用 |
| 实验性功能面板管理 | 复用 `ExperimentalFeatureSettings` 的 Feature 框架 |

## 文件清单

| 文件 | 职责 |
|---|---|
| `packages/suite/src/index.ts` | `SettingsTreeNode` 新增 `type?: string` |
| `packages/suite-base/src/AppSetting.ts` | 新增 `SHOW_SCHEMA_TYPE_NAME` key |
| `packages/suite-base/src/components/SettingsTreeEditor/NodeEditor.tsx` | 展示 schema type |
| `packages/suite-base/src/components/ExperimentalFeatureSettings.tsx` | 开关 UI |
| `packages/suite-base/src/panels/ThreeDeeRender/renderables/*.ts` | 各 renderable 填充 type |

## 子文档路由

| 文档 | 内容 |
|---|---|
| [impl.md](./impl.md) | 技术实现细节：数据模型、填充方式、UI 渲染、开关控制 |
| [design.md](./design.md) | 产品思考、局限与方向 |
