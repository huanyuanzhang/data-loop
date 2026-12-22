# debug_tool 下线补齐清单

后端后续不再发布 `debug_tool/*` 话题后，Foxglove 侧的判断标准不应再是“是否复刻 RViz 的 display 名称”，而应改为：

1. 能否仅依赖原始业务 topic，在前端本地重组出等效可视化
2. 默认布局是否已经切到原始 topic / custom layer，而不是继续依赖 `debug_tool/*`
3. 若仍保留 legacy path，这个 path 是否只是前端兼容别名，而非真实订阅后端 `debug_tool` 话题

## 结论分层

### A. 已摆脱 debug_tool 依赖

这些能力已经可以在前端直接消费原始 topic，`debug_tool` 停发不会成为功能 blocker：

| 能力                                 | RViz 旧入口                                                              | 前端实际来源                                                                                                                  | 现状                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Overlay 文本                         | 默认 `/__lichtblick/overlay/*.text`，兼容 `/debug_tool/*_overlay(.text)` | 前端在 `legacyInfoOverlay.ts` 中展开到 `/pnc/*`、`/localization/output`、`/data_interface/chassis/*` 等原始 topic             | 已完成；`/debug_tool/*` 只是兼容别名                                 |
| 自车模型                             | `/debug_tool/viz/ego_model`                                              | 前端在 `EgoVehicles.ts` 中用自车 `/hmi/vehicle_config` 的车型配置和 `/perception/em/inner/lidar_trailer_detection` 的铰接角，在 3D renderer 内部派生 `ego_model` marker 显示层 | 已完成；legacy path 只在迁移时兼容                                   |
| 感知主障碍物                         | `/debug_tool/perception/viz/object`                                      | `/perception/em/obstacles`                                                                                                    | 已完成 raw converter                                                 |
| 预测障碍物 / 轨迹                    | `/debug_tool/prediction/viz/traj`                                        | `/perception/em/prediction`                                                                                                   | 已完成 raw converter                                                 |
| EM 车道线                            | `/debug_tool/viz/em_lanes`                                               | `/perception/em/lanes`                                                                                                        | 已完成 raw converter                                                 |
| 内部雷达 / LiDAR 目标                | `/debug_tool/perception/viz/em_inner_*_object`                           | `/perception/em/inner/obstacles`                                                                                              | 已完成 raw converter，前端按 source 合并                             |
| NN LOD / FUOD / VLD                  | `/debug_tool/nn/viz/{lod,fuod,vld}`                                      | `/perception/nn/{lod,fuod,vld}`                                                                                               | 已完成 raw converter                                                 |
| Planning 主轨迹                      | `/debug_tool/viz/planning_debug`                                         | `/pnc/planning`                                                                                                               | 已完成 raw converter，且语义比 legacy marker 更完整                  |
| PNC ref lines                        | `/pnc/debug_marker`                                                      | `/pnc/ref_lines`                                                                                                              | 已完成 raw converter                                                 |
| Control debug / predicted trajectory | `visualization_marker_array` / `/pnc/control/predicted_trajectory_topic` | `/pnc/control_debug`、`/pnc/control/predicted_trajectory_topic`                                                               | 已有前端入口；`/pnc/control_debug` converter 已对齐 RViz MarkerArray |

### B. 主要还差布局切换和文档清理

这些能力本身已经有 raw topic 替代，但默认布局或文档里仍残留 `debug_tool` 入口，容易给后续迁移造成误判。

| 项目                                   | 当前残留                                                                                                                                                                     | 影响                                                                   | 建议动作                                                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Drive / Perception / PNC 默认布局      | `autodrive-layouts.json` 中仍保留 `/debug_tool/perception/viz/object`、`/debug_tool/viz/em_lanes`、`/debug_tool/viz/planning_debug`、`/debug_tool/viz/routing` 等 topic 配置 | 后端停发后，这些 legacy topic 会变成“看起来可配置、实际无数据”的死入口 | 把默认布局统一切到 raw topic / 前端派生 topic；overlay text 也优先改成前端 alias，仅保留旧 debug_tool path 兼容 |
| `visualconfig` 系列文档                | 仍以 debug_tool marker topic 为主语                                                                                                                                          | 会让人误以为前端仍需等待后端发 marker                                  | 新增或补充“raw topic 对应关系”，把 `debug_tool` 降级为 RViz 历史语义参考                                        |
| `perception-3d-visualization` 文档措辞 | 多处仍写“展示风格对齐 RViz `/debug_tool/...`”                                                                                                                                | 语义上没错，但容易与“依赖该 topic”混淆                                 | 保留风格对齐表述，同时显式标注“前端实际消费原始 topic”                                                          |

### C. 仍缺前端替代实现

这些项在 RViz 中依赖 `planning_debug_tool` 或其它后端调试节点二次拼装；当前仓库里还没有看到等价的前端 raw-topic 实现。

| 优先级 | 能力                    | RViz / legacy topic                       | 原始 topic 线索                                                             | 当前前端现状                                                                                                                | 缺口                                                                                                                                                                                  |
| ------ | ----------------------- | ----------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0     | Routing 终点标记        | `/debug_tool/viz/routing`                 | `/map/routing`                                                              | 默认布局里仍只保留 legacy topic                                                                                             | ⚠️ 部分完成：`routingConverter` 已注册，方向文字 L/R/S + 剩余距离可显示，但**位置固定在 vehicle 系上方 5m 无法使用**，需等待接入 localization 做坐标变换。布局已切到 `/map/routing`。 |
| P0     | Lead Vehicle 独立图层   | `/debug_tool/viz/lead_vehicle_model`      | `/perception/em/predictionleadervehicle`，并依赖 `/psc/state_output` 选主车 | `LeadVehicles` 按 PSC 选择唯一领航车并发布 synthetic `lead_vehicle_model`，默认布局开启；原始全量 prediction 诊断层默认关闭 | ✅ 已完成；V2V trailer、0.5 秒超时和非 UTM 几何已对齐，已知视觉适配见 lead-vehicle-layer 文档                                                                                         |
| P1     | Prediction Ref Lines    | `/prediction/debug_marker`                | `/prediction/ref_lines`                                                     | 未见默认布局、converter 或文档入口                                                                                          | 缺少 `PredictionReferenceLines` 前端转换                                                                                                                                              |
| P1     | Occ Cluster 调试框      | `/debug_tool/viz/occ_cluster`             | `/pnc/occ_cluster`、`/origin/pnc/occ_cluster`                               | 现有 `OccObstacles` 可视化不是同一语义                                                                                      | 缺少 `planning_msgs.msg.OccCluster` 前端转换                                                                                                                                          |
| P1     | Origin ref lines        | `/origin/pnc/debug_marker`                | `/origin/pnc/occ_cluster` 同源调试链；原始 refline 来源待进一步确认         | 未见前端实现                                                                                                                | 缺少 origin 规划调试链路的前端替代                                                                                                                                                    |
| P2     | Origin planning debug   | `/debug_tool/viz/origin_planning_debug`   | `planning_debug_tool` 内部 origin 版本输出                                  | 未见前端实现                                                                                                                | 缺少 origin planning marker 语义梳理与前端组合                                                                                                                                        |
| P2     | Ego planning loop model | `/debug_tool/viz/ego_planning_loop_model` | 仅看到 legacy publisher，未在前端仓库内定位到稳定 raw source                | 未见前端实现                                                                                                                | 需要先补原始数据来源梳理，再决定是否保留该调试层                                                                                                                                      |

## 逐项说明

### Routing

- RViz 旧显示层订阅 `/debug_tool/viz/routing`
- `planning_debug_tool` 实际原始输入来自 `/map/routing`
- ✅ ~~已完成：`routingConverter`~~ ⚠️ 方向文字 L/R/S 正确，但**位置固定在 vehicle 系上方 5m 无法使用**，需等 localization 接入后再评估方案。

### Lead Vehicle

- RViz 用 `/debug_tool/viz/lead_vehicle_model` 单独画前车
- 前端现在已经有 `PredictionLeadVehicles` 的原始消息 converter，但那是“通用 V2V lead vehicle 列表展示”
- 旧 C++ / 新前端 overlay 兼容层都说明：Lead Vehicle 选择必须依赖 `/psc/state_output`，且只接受 `id == 99990 + vehicle_pos - 1` 的那一条
- `LeadVehicles.ts` 精确订阅 `/perception/em/predictionleadervehicle`、`/psc/state_output` 和 V2V trailer topic，只由 prediction 回调触发选车和发布
- 默认布局开启 synthetic `lead_vehicle_model`，关闭原始全量 prediction 诊断层，避免轨迹重复
- `emObstaclesConverter` 使用最新 PSC 和 0.5 秒内的 prediction 实时重选，并把与选中领航车 x/y 各自相差小于 `0.2m` 的普通 EM obstacle 排除，避免模型重复

结论：**默认显示入口已经是 `lead_vehicle_model`；原始 PredictionLeadVehicles converter 仅作为可手动开启的全量诊断层保留。**

### Prediction Ref Lines

- RViz 的 `PredictionRefLines` 来自 `/prediction/debug_marker`
- `planning_debug_tool` 内部原始订阅是 `/prediction/ref_lines`
- 当前仓库虽然已有该 ROS2 schema，但未看到对应 converter、默认布局入口或文档

结论：这是一个相对独立、边界清晰的补齐项，适合单独补 converter。

### Occ Cluster

- RViz 有 `pnc_occ_box = /debug_tool/viz/occ_cluster`
- 原始上游是 `/pnc/occ_cluster` 和 `/origin/pnc/occ_cluster`
- 当前前端已有 `OccObstacles` 渲染，但它消费的是感知 OCC 轮廓，不是规划 OCC cluster 调试框

结论：不能把 `OccObstacles` 误判为该能力已覆盖，两者语义不同。

## 默认布局清理建议

后端停发 `debug_tool` 后，`autodrive-layouts.json` 建议按以下口径整理：

1. 默认使用 `/__lichtblick/overlay/*.text` 作为 info overlay path，同时兼容旧 `/debug_tool/*_overlay.text`
2. 移除或隐藏所有 3D marker 类 legacy topic
3. 将可见层统一切换为原始 topic：
   - perception: `/perception/em/obstacles`、`/perception/em/lanes`、`/perception/em/prediction`、`/perception/em/inner/obstacles`、`/perception/nn/{lod,fuod,vld}`
   - pnc: `/pnc/planning`、`/pnc/ref_lines`、`/pnc/control_debug`、`/pnc/control/predicted_trajectory_topic`
4. 对于尚未完成前端替代实现的能力，在文档和 layout 注释中明确标出“待迁移”，避免用户误以为 topic 只是没勾选

## 建议实施顺序

1. ~~`routing`~~ ✅ 已完成
2. ~~`lead_vehicle_model`~~ ✅ 已完成并作为默认领航车显示入口
3. `prediction/ref_lines`
4. `occ_cluster`
5. `origin_*` 调试链路

这样排的原因是：前四项都有明确原始 topic，且与现有 3D converter 架构兼容；`origin_*` 需要先补语义梳理，放在后面更稳。
