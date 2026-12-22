# Schema Type 展示 — 技术实现

> 总索引见 [README.md](./README.md)，产品思考见 [insights/schema-type-display.md](../insights/schema-type-display.md)

## 一、数据模型

`packages/suite/src/index.ts:989`

```typescript
export type SettingsTreeNode = {
  // ... 原有字段
  reorderable?: boolean;
  /** Optional schema/type name displayed in the editor. */
  type?: string;
};
```

`type` 是 `SettingsTreeNode` 的顶层字段，与 `label`、`icon` 同级。非必填，仅在数据源填充后生效。

## 二、数据填充

每个 3D renderable 的 `settingsNodes()` 方法在遍历 `this.renderer.topics` 时，`topic.schemaName` 可用。在构建 `SettingsTreeNode` 时直接写入。

以 Markers 为例 (`Markers.ts:75`)：

```typescript
const node: SettingsTreeNodeWithActionHandler = {
  label: topic.name,
  type: topic.schemaName,   // 新增
  icon: "Shapes",
  // ...
};
```

以 pointExtensionUtils 为例 (`pointExtensionUtils.ts:106`)：

```typescript
const node: SettingsTreeNode = {
  type: topic.schemaName,   // 新增
  order: topic.name.toLocaleLowerCase(),
  // ...
};
```

pointExtensionUtils 被 PointClouds、LaserScans、VelodyneScans 三个 renderable 共享，一处修改覆盖三个 topic 类型。

其余 9 个 renderable（Images、Poses、PoseArrays、SceneEntities、Cameras、OccupancyGrids、Polygons、FoxgloveGrid、Urdfs）各自在 inline node 构建处写入。

## 三、UI 渲染

`packages/suite-base/src/components/SettingsTreeEditor/NodeEditor.tsx:438`

渲染逻辑位于 `NodeEditorComponent` 的标签区。原来只有 `Typography` 显示 label，修改后外覆 `Stack`，label 下方条件渲染 type：

```tsx
<Stack flex="1 1 auto" zeroMinWidth>
  <Typography variant="subtitle2" ...>
    <HighlightedText text={settings.label ?? t("general")} ... />
  </Typography>
  {state.open && showSchemaType && settings.type != undefined && (
    <Typography variant="caption" color="text.secondary" noWrap>
      {settings.type}
    </Typography>
  )}
</Stack>
```

三层条件：
1. `state.open` — 节点已展开
2. `showSchemaType` — 用户在 Settings 中开启
3. `settings.type != undefined` — 节点实际有 type 数据

Settings Tree 的 `topics` 根路径节点在显示和隐藏状态下都保持可见性 Checkbox 常驻。
`NodeEditor.tsx` 不再为这些节点应用 hover-only 的 `nodeHeaderVisible` 样式，因此 3D Topics
列表无需移动鼠标即可发现并点击显示/隐藏入口；其他节点和编辑名称等次要操作仍沿用 hover 展示。

## 四、开关控制

`packages/suite-base/src/AppSetting.ts:30`

```typescript
SHOW_SCHEMA_TYPE_NAME = "settings.showSchemaTypeName",
```

在 `ExperimentalFeatureSettings.tsx` 的 `useFeatures()` 中注册为 Feature 项：

```typescript
{
  key: AppSetting.SHOW_SCHEMA_TYPE_NAME,
  name: t("showSchemaTypeName"),
  description: <>{t("showSchemaTypeNameDescription")}</>,
}
```

`NodeEditorComponent` 通过 `useAppConfigurationValue<boolean>()` 读取当前值，默认 `false`。

存储链路：`IAppConfiguration.set()` → localStorage（Web）/ 本地文件（Desktop）。

## 五、i18n

`packages/suite-base/src/i18n/en/appSettings.ts`

```typescript
showSchemaTypeName: "Show schema type name",
showSchemaTypeNameDescription:
  "Display the schema/type name below each expanded topic in the settings panel.",
```

当前仅英文。中文文案暂未翻译（项目 i18n 目录下无 zh 翻译文件）。
