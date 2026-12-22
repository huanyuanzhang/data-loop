---
status: done
owner: AI
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/ThreeDeeRender.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/RendererOverlay.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/InfoOverlayPanel.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/infoOverlay.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legacyInfoOverlay.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/SceneSettings.ts
  - packages/suite-base/src/i18n/en/threeDee.ts
  - packages/suite-base/src/i18n/zh-CN/threeDee.ts
last_updated: 2026-09-24
---

# 3D Panel 信息覆盖层

> 用户帮助文档：[three-dee-info-overlay 使用说明](../../user-guide/business/3d-visualization/common/info-overlay.md)

在 3D panel 顶部增加一个高密度、半透明的字段覆盖层。用户可以从多个 topic 中选择字段，按原始值、枚举语义或两者同时展示，并通过规则做颜色编码。对于历史上由后端提供的 `/debug_tool/*_overlay.text` 文本，前端现在在网页端按 C++ 版 `planning_debug_tool` 的来源 topic 和拼接规则本地重组，并把不同 overlay 分别落在顶部或右下角。默认布局已切到前端自有 alias，避免再误导成“真实后端 topic”。

> 产品思考见 [design.md](./design.md)

## 架构

```text
SceneSettings
  └─ scene.infoOverlay
       ├─ visible / position / columns / fontSize
       └─ items[]
            ├─ path / label / row / sectionTitle / displayMode / colorMode
            └─ rules[]
                 └─ value -> color

ThreeDeeRender
  ├─ 解析 overlay paths
  ├─ 普通字段: 直接订阅 path.topic
  ├─ legacy overlay path: 展开成原始 source topics
  ├─ 用 currentFrame 维护每个 source topic 的最新消息
  ├─ 普通字段继续走 message-path 取值
  └─ legacy overlay 在前端本地拼成带行级颜色的结构化文本

RendererOverlay
  ├─ 快捷按钮：切换 infoOverlay.visible
  └─ <InfoOverlay />
       ├─ 半透明 DOM 卡片覆盖在 canvas 上层
       └─ 顶部按面板高度自适应字号，右下安全信息绝对定位并完整展开
```

当配置依赖的 topic 不在当前数据源的 topic 列表中时，overlay 会在对应位置的底部以弱化文字显示缺失的 topic 名称；topic 存在但当前时间没有消息时仍按原逻辑显示 `—`。

## 设计决策

| 决策                                                 | 说明                                                                                                                                                                                                                                                        |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 做在 3D panel 的 DOM overlay 层，而不是画进 Three.js | 不污染场景渲染逻辑，也不会受相机/坐标系影响                                                                                                                                                                                                                 |
| 复用 message-path 解码链路                           | 直接拿到 `constantName`，枚举值无需重复做 schema 解析                                                                                                                                                                                                       |
| overlay topic 合并进 3D 本身订阅                     | 不额外引入第二套 panel 数据流，跟随 3D 面板生命周期                                                                                                                                                                                                         |
| 布局按行分组再按列排布                               | 每个字段可指定 `row`，同一行内部再按 `columns` 排列                                                                                                                                                                                                         |
| 颜色规则按字符串精确匹配                             | 对枚举名和状态码都够用，复杂阈值后续再扩展                                                                                                                                                                                                                  |
| overlay alias 去 debug_tool 化                       | 默认布局改用 `/__lichtblick/overlay/*.text`，明确这是前端合成字段，不是假装存在的后端 topic                                                                                                                                                                 |
| legacy overlay 保留旧 path                           | 已保存 layout 仍可写 `/debug_tool/*_overlay.text`，但实际由前端改从原始 topic 合成，便于平滑迁移                                                                                                                                                            |
| item 可覆盖位置                                      | 同一 3D panel 内可同时渲染顶部 3 列和右下角 2 列                                                                                                                                                                                                            |
| legacy topic 映射以 C++ 为准                         | 不再依赖旧布局截图或后端组合 topic，统一按 `planning_debug_tool.cpp` 实际读取的原始消息组合                                                                                                                                                                 |
| C++ 作为结构参考，不作为 Deviation 数值真值          | 已确认 C++ `Deviation Statistics` 在部分录包里会累计出异常大的 `Max Pose / Left / Right`，前端借鉴其字段结构和采样方式，但不主动复刻该异常值                                                                                                                |
| overlay 读取 raw message                             | 3D convert 产出的 `MarkerArray` 继续给渲染层使用，但信息覆盖层单独过滤掉 converted 消息，避免原始 proto 被覆盖                                                                                                                                              |
| legacy overlay 行级标色                              | chassis/planning/control 的 builders 输出 `LegacyOverlayLine[]`，按字段判定红/橙（err/weak），safety 系列仍走整卡颜色，规则见 [impl.md §4.5](./impl.md)                                                                                                     |
| 短面板优先避免重叠                                   | 顶部 Chassis / Planning / Control 按面板高度自适应字号，最低 8px；右下 Safety 区绝对定位并完整展开，不参与顶部高度或字号计算。空间不足时 Safety 覆盖场景内容而不压缩或滚动顶部文字；不回写 `scene.infoOverlay.fontSize`                                     |
| Safety 贴右两列优先级布局                            | 右下区整体靠右但为右下角调整视角组件预留 128px；Safety Control 位于左列并获得接近右列的宽度，右列贴底排列 `Guardian 报警 / 控制 / Monitor`。报警增加时仅向上扩展右列高度。报警遍历消息实际字段，只保留值为 `true` 或 `1` 的项，无激活项明确显示“没有激活项” |

## Legacy Overlay 来源

默认布局优先使用以下前端 alias：

- `/__lichtblick/overlay/chassis.text`
- `/__lichtblick/overlay/planning.text`
- `/__lichtblick/overlay/control.text`
- `/__lichtblick/overlay/safety_control.text`
- `/__lichtblick/overlay/safety_monitor.text`
- `/__lichtblick/overlay/safety_guardian_alarm.text`
- `/__lichtblick/overlay/safety_guardian_control.text`

同时前端继续兼容旧 path：

- `/debug_tool/chassis_overlay.text`
- `/debug_tool/planning_overlay.text`
- `/debug_tool/control_overlay.text`
- `/debug_tool/safety_control_overlay.text`
- `/debug_tool/safety_monitor_overlay.text`
- `/debug_tool/safety_guardian_alarm_overlay.text`
- `/debug_tool/safety_guardian_control_overlay.text`

但订阅时会在前端自动展开成原始 topic。当前映射如下：

| overlay alias                                                                                         | 前端实际订阅的原始 topic                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/__lichtblick/overlay/chassis`（兼容 `/debug_tool/chassis_overlay`）                                 | `/localization/output`、`/data_interface/chassis/chassis_info`、`/data_interface/chassis/vehicle_body`、`/psc/state_output`、`/perception/em/predictionleadervehicle`、`/v2v/localization/output`、`/sensorparam`、`/perception/em/lanes`、`/perception/nn/tlr`、`/perception/nn/tan`、`/perception/em/prediction` |
| `/__lichtblick/overlay/planning`（兼容 `/debug_tool/planning_overlay`）                               | `/pnc/planning`、`/localization/output`、`/perception/em/lanes`                                                                                                                                                                                                                                                    |
| `/__lichtblick/overlay/control`（兼容 `/debug_tool/control_overlay`）                                 | `/pnc/control`、`/localization/output`                                                                                                                                                                                                                                                                             |
| `/__lichtblick/overlay/safety_control`（兼容 `/debug_tool/safety_control_overlay`）                   | `/pnc/safety_control`                                                                                                                                                                                                                                                                                              |
| `/__lichtblick/overlay/safety_monitor`（兼容 `/debug_tool/safety_monitor_overlay`）                   | `/pnc/safety_monitor`                                                                                                                                                                                                                                                                                              |
| `/__lichtblick/overlay/safety_guardian_alarm`（兼容 `/debug_tool/safety_guardian_alarm_overlay`）     | `/pnc/safety_guardian`                                                                                                                                                                                                                                                                                             |
| `/__lichtblick/overlay/safety_guardian_control`（兼容 `/debug_tool/safety_guardian_control_overlay`） | `/pnc/safety_guardian`                                                                                                                                                                                                                                                                                             |

## 文件清单

| 文件                                             | 职责                                                      |
| ------------------------------------------------ | --------------------------------------------------------- |
| `ThreeDeeRender.tsx`                             | overlay 配置归一化、topic 订阅合并、最新字段值提取        |
| `RendererOverlay.tsx`                            | 把 overlay 渲染到 3D panel 顶层 DOM                       |
| `InfoOverlayPanel.tsx`                           | 半透明高密度字段卡片 UI、短面板字号避让和 Safety 两列编排 |
| `infoOverlay.ts`                                 | 配置类型、设置树、规则匹配、值格式化及渲染项 path         |
| `renderables/SceneSettings.ts`                   | 在 3D Settings 中暴露 overlay 配置入口                    |
| `i18n/en/threeDee.ts` / `i18n/zh-CN/threeDee.ts` | overlay 文案                                              |

## 子文档路由

| 文档                     | 内容                         |
| ------------------------ | ---------------------------- |
| [design.md](./design.md) | 产品目标、交互取舍、局限     |
| [impl.md](./impl.md)     | 数据流、配置结构、维护注意点 |
