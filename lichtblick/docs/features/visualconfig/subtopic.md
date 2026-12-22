---
status: draft
owner: AI
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TopicMarkers.ts
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
last_updated: 2026-08-17
---

# Topic 子元素展开与显隐控制

3D 面板中，MarkerArray 类型的 topic 可按 `ns`（namespace）字段自动展开为子项，每个子项可独立控制显隐。

## 工作机制

```
┌──────────────────────────────────────────────────────┐
│  3D 面板 Settings Tree                                │
│  ├── Topics                                           │
│  │   └── /pnc/planning                   [👁 toggle] │
│  │       ├── ns: path                    [👁 toggle] │
│  │       ├── ns: traj                    [👁 toggle] │
│  │       ├── ns: planning_info           [👁 toggle] │
│  │       └── ns: obstacle                [👁 toggle] │
└──────────────────────────────────────────────────────┘
```

### 数据流

1. **消息转换**：converter 将原始消息转为 `visualization_msgs.msg.MarkerArray`，每个子元素赋予不同 `ns` 值
2. **渲染管道**：`Markers` SceneExtension 收到 MarkerArray，按 topic + ns 分组管理
3. **设置树**：`settingsNodes()` 遍历已接收的 namespace，为每个 ns 创建子节点
4. **显隐控制**：面板 toggle 写入 `config.topics[<topic>].namespaces[<ns>].visible`，`startFrame()` 逐 ns 读取设置并控制 visible

### 样式语义

Marker topic 的颜色和边框由消息本身定义，设置树不提供 topic 级覆盖：

- topic 级颜色覆盖会抹掉 marker 的逐元素颜色，破坏按对象类型着色；在含多个 namespace 时也无法表达不同子层的颜色。
- `edge` / `*_edge` 等 namespace 是发布端明确提供的几何层，应通过其独立的可见性开关控制；存在这类 namespace 时，渲染器会隐藏自动生成的轮廓，避免重复。没有显式边框层的 topic 保持默认轮廓。
- Marker 被选中时始终写入通用的 `selected_id` 变量；不再为每个 Marker topic 显示自定义选择变量。

### 关键代码位置

| 环节 | 文件 | 说明 |
|------|------|------|
| namespace 分组 | [TopicMarkers.ts](../../packages/suite-base/src/panels/ThreeDeeRender/renderables/TopicMarkers.ts#L49-L62) | `MarkersNamespace` 类，每个 ns 一个实例 |
| marker 分发 | [TopicMarkers.ts](../../packages/suite-base/src/panels/ThreeDeeRender/renderables/TopicMarkers.ts#L79-L100) | `addMarkerMessage()` 按 action/ns/id 路由 |
| 设置树构建 | [Markers.ts](../../packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts#L99-L116) | `settingsNodes()` — 仅当 `namespaces.length > 1` 或唯一 ns 非空时才展开 |
| namespace 显隐 | [TopicMarkers.ts](../../packages/suite-base/src/panels/ThreeDeeRender/renderables/TopicMarkers.ts#L112-L159) | `startFrame()` 读取 `ns.settings.visible` 控制渲染 |
| 配置持久化 | [Markers.ts](../../packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts#L155-L192) | `#handleSettingsActionNamespace` 写入 config |

## Converter 实现

要让消息转换后的 topic 支持子元素展开，converter 必须输出 `visualization_msgs.msg.MarkerArray`：

```typescript
export const exampleConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "some_msgs.msg.SomeType",
  toSchemaName: "visualization_msgs.msg.MarkerArray",  // 关键：输出 MarkerArray
  converter(msg, event) {
    return {
      markers: [
        // DELETEALL 清除上一帧
        { header, ns: "", type: 0, action: 3, ... },
        // 子元素 1
        { header, ns: "group_a", id: 1, type: 7 /*SPHERE_LIST*/, action: 0, points, colors, scale, ... },
        // 子元素 2
        { header, ns: "group_b", id: 2, type: 4 /*LINE_STRIP*/, action: 0, points, colors, scale, ... },
        // ...
      ],
    };
  },
};
```

### 要点

- **ns 即分组键**：相同 `ns` 的 marker 合并为一个 toggle 子项（通常一个 ns 对应一个 marker type）
- **DELETEALL 先行**：每帧首先生成 DELETEALL marker（ns="", action=3），清除该 topic 所有已有 marker
- **id 不与 ns 冲突**：同一 ns 下不同 marker 用不同 id 区分，`DELETE` 操作按 (ns, id) 精准删除
- **ns="" 不展开**：空 ns 不会在面板中生成子节点（`settingsNodes()` 会跳过）
- **schema 匹配自动生效**：`addRosDataType` 已注册 `visualization_msgs.msg.MarkerArray` 到 `MARKER_ARRAY_DATATYPES`，无需额外配置

## 与 SceneUpdate 的对比

| | MarkerArray + ns | SceneUpdate entities |
|----|----|----|
| 子元素分组 | 天然支持（ns 字段） | 不支持（entity 仅有 id） |
| 面板展开 | 自动按 ns 生成子节点 | 整个 topic 只有一个 toggle |
| 独立显隐 | `namespaces[ns].visible` | 无法实现 |
| 清空机制 | DELETEALL marker | deletions 数组 |
| 适用场景 | 需要分组控制多个 3D 元素的 topic | 简单的单一类型展示 |

## 已有应用

| Converter | 子 ns | 内容 |
|-----------|-------|------|
| [planningConverter](../../packages/suite-base/src/messageConverters/laneAndPathConverters.ts#L212-L329) | `path`, `traj`, `planning_info`, `obstacle` | 规划路径、轨迹、元数据标签、障碍物决策 |

## 后续维护

1. **新增 converter**：如需输出多组 3D 元素且希望面板可独立控制，优先使用 MarkerArray + ns 方案
2. **ns 命名**：使用有意义的英文名（如 `path`、`traj`、`obstacle`），面板中直接显示为子节点 label
3. **ns 发布即生效**：首次收到某 ns 的 marker 时，`Markers` 扩展自动调用 `updateSettingsTree()` 刷新面板
