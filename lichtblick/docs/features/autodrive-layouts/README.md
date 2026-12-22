---
status: done
owner: ebag
source_paths:
  - packages/suite-web/public/autodrive-layouts.json
  - packages/suite-base/src/panels/Table/index.tsx
  - packages/suite-base/src/panels/Table/Table.tsx
  - packages/suite-base/src/panels/Table/softwareErrorRows.ts
  - packages/suite-base/src/util/formatTime.ts
  - packages/suite-base/src/components/AppBar/EndTimestamp.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/legacyInfoOverlay.ts
  - packages/suite-base/src/components/AppBar/index.tsx
  - packages/suite-base/src/constants/config.ts
  - packages/suite-base/src/i18n/en/appBar.ts
  - packages/suite-base/src/i18n/zh-CN/appBar.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/LeadVehicles.ts
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts
  - packages/suite-base/src/panels/ThreeDeeRender/camera.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/CameraStateSettings.ts
  - packages/suite-base/src/services/migrateLayout/migrateLegacyToNew3DPanels.ts
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/pncConverters.ts
  - packages/suite-base/src/messageConverters/builtinConverters.ts
  - packages/suite-base/src/components/AppBar/index.tsx
  - packages/suite-base/src/panels/DynamicCharts/index.tsx
  - packages/suite-base/src/panels/Plot/
  - packages/suite-base/src/util/time.ts
  - packages/suite-base/src/i18n/en/plot.ts
  - packages/suite-base/src/i18n/zh-CN/plot.ts
  - packages/suite-base/src/providers/CurrentLayoutProvider/index.tsx
  - packages/suite-base/src/providers/CurrentLayoutProvider/constants.ts
  - packages/suite-base/src/providers/CurrentLayoutProvider/IncompatibleLayoutVersionAlert.tsx
  - packages/suite-desktop/src/webpackRendererConfig.ts
last_updated: 2026-09-07
---

# Autodrive 默认布局

> 用户帮助文档：[autodrive-layouts 使用说明](../../user-guide/business/layouts/autodrive-layouts.md)

> 产品思考见 [design.md](./design.md) · 实现细节见 [impl.md](./impl.md)

## 架构图

```text
autodrive-layouts.json (packages/suite-web/public/)
  │
  ├─ [web]  serve 为静态文件  ./autodrive-layouts.json
  │      CurrentLayoutProvider.init → fetch() → 新用户自动应用
  │
  └─ [desktop]  webpack CopyPlugin → renderer 输出目录
         CurrentLayoutProvider.init → fetch() → 新用户自动应用
```

## 设计决策

| 决策                                                                      | 理由                                                                                                                                                                                                |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JSON 文件放在 `public/` 下                                                | Web 端可直接 serve；替换文件即生效，无需重新编译                                                                                                                                                    |
| 仅在无保存布局时自动应用                                                  | 有用户配置时尊重用户选择，避免覆盖已有工作                                                                                                                                                          |
| AppBar 提供“一键恢复默认布局”                                             | 回放现场若有人临时拖拽面板，可直接把当前布局 working copy 重置为 bundled 默认布局，减少手工恢复成本                                                                                                 |
| 不通过 LayoutLoader 机制注入                                              | 避免在布局列表中多出占位项，体验更简单                                                                                                                                                              |
| desktop 通过 CopyPlugin 复制 JSON                                         | Electron renderer sandbox 中用 `fetch` 读取                                                                                                                                                         |
| 布局通过 `LayoutData.version` 与 `MAX_SUPPORTED_LAYOUT_VERSION` 同步 bump | 旧用户加载时检测到 `version < MAX`，复用 `IncompatibleLayoutVersionAlert` 提供"升级 / 保留"两个按钮，升级会新建 `Default v{N}` 并切换，旧布局保留                                                   |
| 感知新 topic 默认在对应视图开启                                           | `drive` 与 `perception` 视图各自的 3D 面板可直接看到新增感知层，无需用户手动勾选                                                                                                                    |
| 3D 信息覆盖层去掉 debug_tool 命名误导                                     | 默认布局改写 `/__lichtblick/overlay/*.text`，明确这是前端本地合成字段，不是后端真实 topic                                                                                                           |
| 3D 信息覆盖层保留 legacy overlay path                                     | 已保存 layout 仍兼容 `/debug_tool/*_overlay.text`，网页端继续在本地从原始 topic 重新组合                                                                                                            |
| Drive 视图 overlay 分区摆放                                               | 顶部继续保留 3 列主信息，右下角安全信息为 Safety Control / Safety Monitor / Safety Guardian 报警 / Safety Guardian 控制 四张卡片，同一行并排，减少对主画面遮挡                                      |
| Safety Guardian 覆盖层新增                                                | `/pnc/safety_guardian` 拆为两个 item 各占一列：报警列遍历 `alarms` 实际字段并显示激活项，控制列显示 `control` 的 4 行；任一报警置位两列整块橙色，紧急制动/转向置位整块红色，原有 Safety Control / Safety Monitor 不受影响 |
| 默认 3D 标签统一缩放且缩小                                                | Drive / Perception / PNC / NN Monitor 的所有 marker 标签使用世界尺寸、随相机缩放；统一字号为 0.3m，降低对近处障碍物的遮挡                                                                           |
| 默认 2D 俯视视图                                                          | 四个 bundled 3D 面板及离线回退基础面板均默认使用正交相机；用户仍可在 View 设置中切回透视相机                                                                                                        |
| 默认隐藏 EM 障碍物测量与多边形轮廓                                        | 四个默认 3D 视图均关闭 `/perception/em/obstacles` 的 `measurement` 与 `polygon` namespace，减少调试几何对主障碍物展示的干扰                                                                         |
| Routing 转换器已注册但位置不可用                                          | 方向文字 L/R/S 正确，但固定 vehicle 系上方 5m，无法显示 routing 终点真实位置，待接入 localization 后决定方案                                                                                        |
| Stop line 复用 EM 车道 converter                                          | stop line 几何直接来自 `/perception/em/lanes.lane_info`，不再额外派生 synthetic topic                                                                                                               |
| 默认仅 Perception / PNC 显示 `refline_turn`                               | Drive 默认关闭整个 `/pnc/ref_lines` topic；Perception / PNC 保留左/右变道 turn 球+箭头，避免 Drive 面板出现顶层开启但所有子层关闭的状态                                                             |
| 顶部 AppBar 并排显示双版本                                                | `dviz版本` 读取构建时的 `package.json.version`；其左侧高亮真实的 `/app_version` 智驾发布版本前缀                                                                                                    |
| 软件错误详情使用独立展开行                                                | 保持错误主行紧凑稳定，长 `info` 文本在其下方跨列展示，避免撑高主行                                                                                                                                  |
| 默认 Drive 集成状态与调试面板                                             | 左侧为 3D 与其下方的 StatusPanel；右侧顶部为 DataCollectionDebug，下面是 H265 图像、CPU 与软件错误，HTTPS 云端按 hideOnHttps 规则裁剪这两个面板                                                          |
| 默认 H265 面板统一直播放                                                  | Drive 与 Perception 的三个摄像头都使用 `DirectH265Video`，优先 WebCodecs 视频轨道并在不支持时自动回退 MSE                                                                                           |
| 领航车默认只显示 synthetic 模型层                                         | `lead_vehicle_model` 默认开启；原始 `/perception/em/predictionleadervehicle` 通用诊断层默认关闭，避免全量预测轨迹与选中领航车轨迹重复                                                               |
| AEB-T 默认仅显示合成文本层                                                | Drive 与 Perception 隐藏原始 `/perception/em/safety_related_obstacles`，启用 `safety_aeb_targets.aeb`；布局版本升至 61，推送关联普通 EM 目标后的默认显示策略                                        |

## 子文档

| 文档                                               | 内容                                   |
| -------------------------------------------------- | -------------------------------------- |
| [design.md](./design.md)                           | 默认布局的产品思路与升级策略           |
| [impl.md](./impl.md)                               | 默认布局的加载、版本化与面板组织实现   |
| [impl-debug-tool-gap.md](./impl-debug-tool-gap.md) | 后端停发 `debug_tool` 后的前端补齐清单 |
