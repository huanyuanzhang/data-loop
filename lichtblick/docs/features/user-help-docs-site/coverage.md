# Feature 用户文档覆盖矩阵

> 归属 [README.md](./README.md) · 由 `scripts/check-feature-docs.sh <feature>` 自动校验

约定：每个 feature 目录在此登记一行，`处置` 列为 `page`（已写用户条目，须有匹配 `feature_id` 的 `docs/user-guide/**` 页 + feature README 反链）或 `skip`（非用户功能，写明理由）。

## 已写用户条目（page，共 37）

| feature                     | 处置 | user-guide 条目                                                            |
| --------------------------- | ---- | -------------------------------------------------------------------------- |
| ai-control                  | page | docs/user-guide/business/extensions/ai-control.md                          |
| autodrive-layouts           | page | docs/user-guide/business/layouts/autodrive-layouts.md                      |
| autonomy-version-indicator  | page | docs/user-guide/business/getting-started/autonomy-version-indicator.md     |
| baidumap-panel              | page | docs/user-guide/business/panels/baidumap.md                                |
| cece                        | page | docs/user-guide/business/panels/vehicle-diagnostics.md                     |
| data-collection-debug       | page | docs/user-guide/business/panels/data-collection-debug.md                   |
| data-socket                 | page | docs/user-guide/business/data-connectivity/websocket-remote.md             |
| dynamic-charts              | page | docs/user-guide/business/panels/dynamic-charts.md                          |
| ebag-local                  | page | docs/user-guide/business/data-connectivity/ebag-local.md                   |
| grid                        | page | docs/user-guide/business/3d-visualization/grid.md                          |
| h265                        | page | docs/user-guide/business/panels/h265-video.md                              |
| i18n-zh-CN                  | page | docs/user-guide/business/getting-started/language-settings.md              |
| layout                      | page | docs/user-guide/business/layouts/layout-storage.md                         |
| lead-vehicle-layer          | page | docs/user-guide/business/3d-visualization/lead-vehicle-layer.md            |
| login                       | page | docs/user-guide/business/data-connectivity/login.md                        |
| multi-board-visualization   | page | docs/user-guide/business/3d-visualization/multi-board.md                   |
| native-h265-video-surface   | skip | MPV 是 H.265 视频解码的 Linux 兼容后端，入口和使用说明统一并入 h265 页面   |
| nn-monitor-layout           | page | docs/user-guide/business/layouts/nn-monitor-layout.md                      |
| perception-3d-visualization | page | docs/user-guide/business/3d-visualization/perception-3d.md                 |
| playback-performance        | page | docs/user-guide/business/playback-and-timeline/playback-performance.md     |
| pnc                         | page | docs/user-guide/business/3d-visualization/pnc-visualization.md             |
| radar-lidar                 | page | docs/user-guide/business/3d-visualization/radar-lidar.md                   |
| raw-messages-perf           | page | docs/user-guide/business/panels/raw-messages.md                            |
| schema-type-display         | page | docs/user-guide/business/panels/schema-type-display.md                     |
| sensorparams-calibration    | page | docs/user-guide/business/3d-visualization/data-interface/sensorparams.md   |
| three-dee-camera-frame-view | page | docs/user-guide/business/3d-visualization/data-interface/camera-display.md |
| three-dee-image-plane-projection | page | docs/user-guide/business/3d-visualization/data-interface/image-plane-projection.md |
| three-dee-info-overlay      | page | docs/user-guide/business/3d-visualization/info-overlay.md                  |
| three-dee-legend            | page | docs/user-guide/business/3d-visualization/legend.md                        |
| three-dee-topic-staleness   | page | docs/user-guide/business/3d-visualization/topic-staleness.md               |
| timeline                    | page | docs/user-guide/business/playback-and-timeline/timeline.md                 |
| toll-gate-state             | page | docs/user-guide/business/3d-visualization/toll-gate-state.md               |
| topic-list-raw-message      | page | docs/user-guide/business/panels/topic-list-raw-message.md                  |
| track-history               | page | docs/user-guide/business/3d-visualization/track-history.md                 |
| traffic-light-state         | page | docs/user-guide/business/3d-visualization/traffic-light-state.md           |
| url-playback                | page | docs/user-guide/business/data-connectivity/url-playback.md                 |
| visualconfig                | page | docs/user-guide/business/3d-visualization/debug-tool-config.md             |

## 非用户功能（skip，共 9）

| feature                   | 处置 | 排除理由                                                                                                                                                  |
| ------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| custom-db3-msgs           | skip | status=deprecated，自定义 ROS2 `.db3` 解析已废弃；用户侧仅在 ebag-local 页提示"建议转 mcap/ebag"，不写独立使用文档                                        |
| build-bundle-optimization | skip | 内部构建产物瘦身（关 source map / splitChunks / sideEffects），用户无可操作入口，行为与界面不变，仅影响发布包体积与缓存                                   |
| introduce                 | skip | 非 markdown feature 目录，仅 `index.html` 可视化功能全景页（18 图 + 4 交互场景），本身即面向用户的成品，不再生成 user-guide 页；tour.md 已反链指向该 HTML |
| openspec-workflow         | skip | 内部研发流程工具（openspec 变更管理与文档门禁），不面向终端使用者                                                                                         |
| optimization-roadmap      | skip | 内部性能治理路线图/排期文档，非可操作功能；用户可见的性能现象已并入 playback-performance 页                                                               |
| problem-deal              | skip | 内部问题处理记录（Shink.md 等零散诊断笔记），非稳定功能，无面向用户的固定行为可描述                                                                       |
| proto-update              | skip | 内部 proto 定义编译/兼容性维护工程，用户不直接感知；其对外效果（protobuf 反序列化）在 ebag-local 技术备注中提及                                           |
| threepro                  | skip | 内部 Three.js 高级渲染组件库（SmoothPolyline 等），无独立用户入口，作为面板实现细节存在于多篇 3D 页技术备注                                               |
| user-help-docs-site       | skip | 帮助中心自身：入口即「帮助 → 文档」与站内搜索，使用方式不言自明，不写独立业务说明页                                                                       |
| release-notes             | page | docs/user-guide/releases/index.md                                                                                                                         |

## 覆盖矩阵外的补充内容页（不绑定单一 feature）

| 页面                                                                                                   | 说明                                           |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| getting-started/index.md, tour.md                                                                      | 界面总览导览，跨功能，tour 反链 introduce HTML |
| business/{panels,3d-visualization,layouts,data-connectivity,playback-and-timeline,extensions}/index.md | 各业务分区导航页                               |
| business/troubleshooting.md                                                                            | "看不到某东西"跨功能排查总表                   |
| docs/**、guides/**                                                                                     | foxglove-docs 全量迁移（105 篇），英文原样保留 |

## 游离 .md 素材文件（非目录）

| 文件                                      | 处置                                                                                      |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| docs/features/perception-visualization.md | 调研素材，字段/展示策略已并入 perception-3d.md 与 `perception-3d-visualization/messages/` |
| docs/features/track_history.md            | 迁移存根，指向 track-history 目录，用户页见 track-history.md                              |
