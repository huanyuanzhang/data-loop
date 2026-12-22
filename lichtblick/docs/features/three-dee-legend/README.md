---
status: done
owner: AI
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/Legend.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
  - packages/suite-base/src/panels/ThreeDeeRender/RendererOverlay.tsx
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/FrontFourDRadar.ts
  - packages/suite-base/src/messageConverters/pncConverters.ts
  - packages/suite-base/src/i18n/en/threeDee.ts
  - packages/suite-base/src/i18n/zh-CN/threeDee.ts
last_updated: 2026-08-27
---

# 3D 图例

> 用户帮助文档：[three-dee-legend 使用说明](../../user-guide/business/3d-visualization/common/legend.md)

3D 面板左下角的图例面板，根据当前已订阅且可见的 topic 动态渲染颜色说明。核心原则：**图例必须与实际渲染颜色一致**，且反映着色的真实语义——离散语义着色展示「颜色→含义」映射，连续着色展示带数值的色带。

```text
config.topics (visible) ─┐
renderer.topics (schema) ┼─► Legend ─► legendTopicMap.getLegendItemsForTopics
renderer Markers 实际色 ─┘                 ├─ 按 TOPIC_MATCH_RULES 匹配
                                           └─ 按 category 分组渲染
颜色单一来源: messageConverters/colors.ts ──► converter 渲染 + 图例共用
```

| 决策           | 选择                                                             | 原因                                                                                                                                                                                        |
| -------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 颜色来源       | 统一来自 `colors.ts`                                             | converter 与渲染扩展（如 FrontFourDRadar）共用一份颜色，改一处即同步（DRY）                                                                                                                 |
| topic 单色着色 | `single` / `categorical`                                         | Prediction/NN 的 box 使用 topic 固定色；EM/OCC/4D Radar 按类型展示语义色；OCC polygon 对齐 RViz 固定绿/红                                                                                   |
| 连续着色       | `colorbar`（渐变色带 + 数值范围）                                | planning/预测轨迹/速度箭头按速度连续映射，需展示色带与 0–28 m/s 刻度                                                                                                                        |
| 图元形状       | `LegendShape`（基础图元 + 4D 雷达俯视图标）                      | 图例色块形状与 3D 实际图元一致：车道线和 EM 中心线是线、需要表达间断的标线是虚线、箭头是箭头、轨迹点是点、决策围栏是半透明面板；4D 雷达直接展示空心圆、菱形、车辆、卡车、摩托、行人与实心圆 |
| 标题来源       | 默认规则 label，OCC polygon 按 topic 区分，VOCC/AVM 使用独立规则 | `occ_polygons` 与 `occ_polygons_target` 分别显示绿/红固定色；`vocc_polygons` 不复用 OCC 语义；AVM 普通线用品红、路沿用蓝色区别 VLD                                                          |
| 子项折叠       | categorical/colorbar 条目默认折叠                                | EM/OCC/Prediction 等障碍物子项多，折叠保持面板紧凑；Planning/轨迹仍按轨迹分组                                                                                                               |

> 产品思考见 [design.md](./design.md) · 实现细节见 [impl.md](./impl.md)
