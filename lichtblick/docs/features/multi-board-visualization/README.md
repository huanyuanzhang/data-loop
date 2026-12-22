---
status: done
owner: TBD
source_paths:
  - packages/suite-base/src/AppSetting.ts
  - packages/suite-base/src/components/AppBar/BoardModeToggle.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/boardTopics.ts
  - packages/suite-base/src/panels/ThreeDeeRender/ThreeDeeRender.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/legacyInfoOverlay.ts
  - packages/suite-base/src/panels/ThreeDeeRender/Renderer.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/AebTargets.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/LeadVehicles.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrackHistory.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficLights.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/FrontFourDRadar.ts
  - packages/suite-base/src/components/AppBar/AutonomyVersion.tsx
  - packages/suite-base/src/messageConverters/pncConverters.ts
  - packages/suite-web/public/autodrive-layouts.json
  - docs/features/multi-board-visualization/slave-topics-confirmed.md
last_updated: 2026-09-28
---

# 主从板 3D 可视化

> 用户帮助文档：[multi-board-visualization 使用说明](../../user-guide/business/3d-visualization/common/multi-board.md)

> 产品思考见 [design.md](design.md)；技术实现见 [impl.md](impl.md)。

在 AppBar 提供“主 / 从”全局模式。普通 3D 图层继续使用真实 topic 名称，信息覆盖层和跨 topic SceneExtension 在消费边界解析活动板卡输入；同一时刻只保留一套 synthetic 输出。

前向 4D 雷达在两种模式下分别使用 `/data_interface/sensor/front_4d_radar` 与
`/slave/data_interface/sensor/front_4d_radar`，并同步切换对应的 localization 输入。

## 数据流

```text
全局板卡模式
  ├─ 普通 3D topic：按真实 /topic 与 /slave/topic 控制订阅
  ├─ 信息覆盖层：显式路由表 -> canonical 主/从消息视图 -> 旧 builder
  └─ SceneExtension：活动板输入 -> 固定 synthetic topic
```

## 设计决策

| 决策                  | 说明                                                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 从板 topic 以清单为准 | [slave-topics-confirmed.md](slave-topics-confirmed.md) 是从板能力唯一权威（A 从板自有 / B 主从共用 / C 暂不处理） |
| 不做全局 alias        | Raw Messages 和 3D 设置保留 `/slave/...`，便于排查数据来源                                                        |
| 使用显式路由表        | 区分从板专用、主从共用 topic 和非规则命名，不依赖简单去前缀                                                       |
| 缺失从板数据不展示    | 从板没有权威输入时，不生成对应 overlay/derived 结果                                                               |

## 子文档路由

| 文档                                                   | 内容                                                            |
| ------------------------------------------------------ | --------------------------------------------------------------- |
| [design.md](design.md)                                 | 模式语义、诊断可见性和范围边界                                  |
| [impl.md](impl.md)                                     | 路由、订阅、状态隔离、布局与验证                                |
| [slave-topics-confirmed.md](slave-topics-confirmed.md) | 从板 topic 唯一权威清单（A 从板自有 / B 主从共用 / C 暂不处理） |
