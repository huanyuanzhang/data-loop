---
status: known-issue
owner: bailihua
source_paths:
  - packages/suite-base/src/panels/RawMessages/index.tsx
  - packages/suite-base/src/panels/RawMessagesVirtual/VirtualizedTree.tsx
  - packages/suite-base/src/panels/RawMessagesVirtual/flattenTreeData.ts
last_updated: 2026-06-05
---

# RawMessages 大数据量卡顿排查

> 用户帮助文档：[raw-messages-perf 使用说明](../../user-guide/panels/raw-messages.md)

## 问题现象

原始消息面板（`RawMessages`）在展示大数据量消息时会出现明显卡顿，表现为：

- 展开节点后主线程被阻塞，界面卡顿数百毫秒甚至数秒
- 滚动时掉帧严重
- 展开/折叠整棵树时浏览器可能无响应

消息体积较大（数百 KB 级、嵌套节点数万个）时尤其明显。

## 根因分析

`packages/suite-base/src/panels/RawMessages/index.tsx` 直接使用了 `react-json-tree` 的 `<Tree>`：

- 一次性把所有展开节点渲染到 DOM，**没有虚拟化**
- 每个节点都是独立的 MUI/React 组件，DOM 节点数随消息规模线性增长
- `shouldExpandNode`、`valueRenderer`、`postprocessValue` 等回调在每次渲染时对所有节点同步执行
- 整棵树被放在一个 `<Stack>` 滚动容器里，DOM 规模 = 整棵树规模

`react-json-tree` 适合小到中等规模的数据展示，对深度嵌套或超长数组（点云、轨迹、图像元数据等）无法承载。

## 解决方向

仓库内已有虚拟化版本 `RawMessagesVirtual`（`packages/suite-base/src/panels/RawMessagesVirtual/`）：

- `flattenTreeData.ts` 把树形结构展平为一维节点列表
- `VirtualizedTree.tsx` 基于窗口化只渲染可视区域内的节点
- 节点总数再多，渲染成本也只和可视区高度相关

排查路径（按优先级）：

1. **优先建议用户切换到 `RawMessagesVirtual` 面板**，确认卡顿是否消失。
2. 若必须保留原面板，限制单条消息体积：
   - 在 topic path 中用下标/过滤缩小查询范围（例如 `topic.field[:100]`）
   - 使用 "collapse all" 减少默认展开节点数
3. 开发侧可评估：
   - 给 `<Tree>` 增加节点数量阈值，超过时自动折叠或提示切换到虚拟面板
   - 将 RawMessages 整体迁移到虚拟化实现（长期方向）

## 复现方法

1. 选择一个包含大数组的消息 topic（如感知/点云相关 channel）
2. 在 RawMessages 面板中点击 "expand all"
3. 观察主线程卡顿时长（Chrome DevTools Performance 可看到长任务）

## 关联文档

- 面板入口：`packages/suite-base/src/panels/RawMessages/index.tsx`
- 虚拟化实现：`packages/suite-base/src/panels/RawMessagesVirtual/`
- 共享逻辑：`packages/suite-base/src/panels/RawMessagesCommon/`
