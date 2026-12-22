---
title: 原始消息面板与大消息性能
feature_id: raw-messages-perf
order: 5
source_paths:
  - packages/suite-base/src/panels/RawMessages/
  - packages/suite-base/src/panels/RawMessagesVirtual/
ai:
  capabilities:
    - topic.sample
    - topic.query-range
---

# 原始消息面板与大消息性能

![原始消息 JSON 树面板](../../images/raw-messages.png)

## 功能是什么

原始消息（Raw Messages）面板把单个 topic 的消息以 JSON 树形式逐字段展开，是核对字段值、消息结构和时间戳的最终手段。面对点云、轨迹等超大消息时，仓库另提供虚拟化版本 **Raw Messages Virtual** 解决卡顿。

## 入口与按钮位置

- 添加面板 → **原始消息**（或 **Raw Messages Virtual**）。
- 面板顶部输入 topic 名（带自动补全）；点击左侧栏 Topics 列表中的某一行会自动在右侧栏打开该 topic 的原始消息视图（见[独立 Topics 原始数据查看](./topic-list-raw-message)）。

# 原始消息面板
首先添加面板或者更新面板
![alt text](../../images/change2raw.png)

输入查询的topic，这里是可以输入 消息路径的的 参考 [消息路径语法](./message-path-syntax.md)
![alt text](../../images/raw-path.png)

复制结果或者查看结果
![alt text](../../images/row-detail.png)

## 展示逻辑与"为什么看不到"排查

1. **面板显示无数据**：未选择 topic、topic 名拼错、或当前数据源没有该 topic。
2. **展开节点后界面卡死数百毫秒以上 / 滚动掉帧**：这是已知问题——标准 Raw Messages 使用 `react-json-tree` 全量渲染，遇到数百 KB、节点数万的深层嵌套消息（点云、轨迹、图像元数据）必然卡顿。
   - **首选方案：把面板换成 Raw Messages Virtual**（同一 topic 路径不变），虚拟化只渲染可视区节点；
   - 或缩小查看范围：在消息路径里用下标/字段过滤（如 `/points[0]`）只看关心的部分；
   - 或改用 Message Path 相关面板取单值。
3. **展开/折叠整棵树导致浏览器无响应**：同上，换虚拟化面板。
4. **切换 topic 后面板转圈**：大消息反序列化需要时间，等待或 seek 到更靠后的位置。

## 技术备注

- 根因：`panels/RawMessages/index.tsx` 一次性渲染所有展开节点，每个节点独立组件，DOM 规模随消息规模线性增长；`shouldExpandNode` / `valueRenderer` 等回调对全部节点同步执行。
- 虚拟化实现：`panels/RawMessagesVirtual/`，`flattenTreeData.ts` 展平树 + `VirtualizedTree.tsx` 窗口化渲染。
- 功能文档：`docs/features/raw-messages-perf/`
