---
title: Topics 列表原始数据查看
feature_id: topic-list-raw-message
order: 7
source_paths:
  - packages/suite-base/src/components/TopicList/
  - packages/suite-base/src/components/RawMessagesSidebar.tsx
ai:
  capabilities:
    - topic.list
    - topic.sample
---

# Topics 列表原始数据查看

![从 Topics 列表打开原始消息](../../images/raw-messages1.png)

## 功能是什么

在左侧栏 **Topics** 列表里单击任意 topic 行，右侧栏自动打开该 topic 的原始消息视图，免切面板、免手敲 topic 名，即可浏览每帧消息内容并配合行内频率统计定位问题 topic。

## 入口与按钮位置

1. 「视图」菜单 → 显示左侧栏 → 切到 **Topics** 标签页。
2. 单击某 topic 的**行**（不是搜索结果里的字段路径行）。
3. 右侧栏随即打开 **Raw Messages** 标签，展示该 topic 消息；再点其他 topic 行，右侧栏内容跟随切换。

## 展示逻辑与"为什么看不到"排查

1. **点了 topic 行但右侧没反应**：
   - 点击的是搜索结果中的**字段路径行**（如 `/topic/field`）——字段路径行保持原有的选择/拖拽行为，不触发原始消息打开；
   - 右侧栏被隐藏：「视图」→ 显示右侧栏。
2. **右侧栏打开了但是空的**：当前时间点该 topic 没有消息，播放或 seek。
3. **想看大消息不卡顿**：右侧栏视图与独立面板共享同一套树渲染；点云等超大 topic 建议改用虚拟化面板，见[原始消息面板与大消息性能](./raw-messages)。
