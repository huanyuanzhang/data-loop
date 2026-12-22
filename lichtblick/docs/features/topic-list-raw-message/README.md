---
status: done
owner: suite-base
source_paths:
  - packages/suite-base/src/components/TopicList/TopicList.tsx
  - packages/suite-base/src/components/TopicList/TopicRow.tsx
  - packages/suite-base/src/components/DirectTopicStatsUpdater.tsx
  - packages/suite-base/src/components/TopicList/openTopicInRawMessages.ts
  - packages/suite-base/src/components/RawMessagesSidebar.tsx
  - packages/suite-base/src/Workspace.tsx
last_updated: 2026-07-21
---

# 独立 Topics 列表原始数据查看

> 用户帮助文档：[topic-list-raw-message 使用说明](../../user-guide/panels/topic-list-raw-message.md)

> 产品思考见 [design.md](./design.md)

## 架构图

```text
左侧 Topics 列表
      │ 点击 topic 行
      ▼
TopicList
      │ 打开右侧 Raw Messages
      ▼
RawMessagesSidebar 展示该 topic 的原始消息
```

## 设计决策

| 决策             | 说明                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------ |
| 只处理 topic 行  | 搜索结果中的消息字段路径行继续保持原有选择和拖拽行为。                                                 |
| 右侧栏展示       | 点击后自动打开右侧 Raw Messages 标签，不新增主布局面板。                                               |
| 保留列表选择行为 | 点击 topic 仍会更新 Topics 列表的选中状态。                                                            |
| 复用行刷新统计   | Topics 使用虚拟列表；复用行的 `data-topic` 变化时必须重新写入统计，避免残留前一 topic 的 Hz 与消息数。 |

## 子文档路由

| 文档                     | 内容                         |
| ------------------------ | ---------------------------- |
| [design.md](./design.md) | 产品目标、交互范围与局限     |
| [impl.md](./impl.md)     | 点击链路、布局更新与维护要点 |
