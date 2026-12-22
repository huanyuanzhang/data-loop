---
title: 3D 图例
feature_id: three-dee-legend
order: 204
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/Legend.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
ai:
  capabilities:
    - topic.list
    - panel.settings.set
---

# 3D 图例

![3D 面板设置、坐标系与图例中的 topic 和颜色](../../../images/legend.png)

## 功能是什么

3D 面板左下角的图例：按**当前已订阅且可见**的 topic 动态生成颜色说明。离散语义着色给出「颜色 → 含义」映射；速度、距离等连续着色给出带数值的色带。核心契约：**图例与实际渲染颜色永远一致**（同一份颜色来源）。

## 入口与按钮位置

- 点击 3D 画布工具栏的 **显示图例** 打开或收起图例。
- 也可以在 3D 面板 **Settings（齿轮）** 的场景设置中管理图例可见性。
- 图例展示的是当前已经启用且有渲染结果的图层，不是所有录制 topic 的完整清单。

## 展示逻辑与"为什么看不到"排查

1. **图例区空白**：当前没有任何"已订阅且可见"的可图例化 topic——先按[感知数据可视化](../perception)把图层勾出来。
2. **某层有颜色但图例没有它**：该 topic 没有图例映射规则（`TOPIC_MATCH_RULES` 未覆盖，如用户自定义 topic 名）；这是保守设计，宁缺勿错。
3. **颜色对不上**：确认图例反映的是当前板卡模式；主/从切换后 topic 不同图例内容也不同。
4. **图例太长遮住场景**：关闭图例或收起相关图层。

## 如何读图例和修改样式

图例条目通常同时显示语义名称、来源 topic 和颜色/图形样式。例如障碍物、车道线、规划轨迹和预测轨迹会按各自的规则使用不同颜色或线型。先点击分类右侧的小三角，展开分类后再查看具体条目；例如“自车”分类展开后才能看到 `Ego Model / ego_model` 以及牵引车、挂车。点击具体图例条目可控制对应图层；要修改颜色、线宽、透明度或标签，回到 Settings → Topics，打开对应 topic 的更多操作，或打开负责该图层的 `SceneExtension` 设置。图例用于确认修改后的最终显示效果。

## 技术备注

- 数据源：`config.topics`（visible）+ `renderer.topics`（schema）+ Markers 实际用色；`legendTopicMap.getLegendItemsForTopics` 匹配后按 category 分组渲染。
- 颜色唯一定义在 `messageConverters/colors.ts`，converter 与图例共用，禁止各自取色。
- 文案：`i18n/{en,zh-CN}/threeDee.ts`。
- 功能文档：`docs/features/three-dee-legend/`
