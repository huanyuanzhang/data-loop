---
title: 历史轨迹点
feature_id: track-history
order: 80
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrackHistory.ts
ai:
  capabilities:
    - topic.schema
    - panel.settings.set
---

# 历史轨迹点

![track_history 展开后的 3D 场景、输入子项与图例](../../../../images/3d-track-history.png)

## 功能是什么

在 3D 面板中用点串显示**本车**与**领航车**最近 50m 的历史轨迹：本车白色、领航车红色，支持 3D 透视和 2D 俯视视角。用于判断车辆实际走过的位置与规划路径是否贴合。

## 入口与按钮位置

- 3D 面板设置 → Topics → 勾选 synthetic topic **`track_history`**，再展开其子项 `ego_vehicle_path`（三个默认 3D 面板布局均已打开）。
- 无需选原始数据 topic：轨迹由当前板卡的定位与领航车消息自动聚合。
- 使用面板的 2D/3D 切换按钮切换视角，两种视角均显示同一组轨迹点。

## 展示逻辑与"为什么看不到"排查

1. **列表里没有 `track_history`**：该 topic 只有在能拿到活动板定位消息时才会生成——未连接数据源或从板模式缺定位时不出现。
2. **轨迹只有很短一段**：只显示最近 50m，播放位置之前的历史按设计截断；seek 回放一段时间后自然会变长。
3. **轨迹点被道路面/路径线遮住**：渲染高度固定 1.5m、点径 0.3m，若仍被遮，关闭其他路径图层对比。
4. **领航车轨迹缺失**：领航车轨迹依赖 prediction leader 消息与 `psc/state_output`；某时刻没有领航车就没有对应红点。
5. **切主/从后轨迹变化**：自车轨迹只取当前板的定位，排除另一块板与 V2V 车辆，属预期。
6. **2D 缩小后点太小**：点径是场景中的 0.3m，会随视图缩放；放大视图，并确认 `track_history` 和对应路径子项已勾选。

## 技术备注

### 字段、筛选和生命周期

`TrackHistory` 订阅当前板的 `/localization/output`、`/psc/state_output` 与 `predictionleadervehicle`。定位 `pose/position` 通过有效时间进入 `ego_vehicle_path/1`；领航车位置来自 prediction 中与 `99990 + vehicle_pos - 1` 匹配的目标，进入 `lead_vehicle_path/2`。每条路径只保留最近 `50m`，点高度固定约 `1.5m` 以避免贴地遮挡。

定位无效时不追加本车点；没有匹配领航车时不生成红色路径。extension 在 `startFrame()` 聚合本帧消息，主/从切换、seek、面板清理和数据源切换会清空路径缓存，重新收到数据后重建，避免跨板卡或未来时间的轨迹混入当前场景。

- 数据流：活动板 `localization/output` + `/psc/state_output` + 活动板 `predictionleadervehicle` → TrackHistory SceneExtension → `track_history` MarkerArray（`ego_vehicle_path/1`、`lead_vehicle_path/2`）。
- 前车选择规则 `99990 + vehicle_pos - 1`，对齐 C++ `planning_debug_tool`。
- 点图元使用 `SPHERE_LIST` 的实例化球体，点径为世界尺寸 0.3m；2D 正交视角和 3D 透视视角均按相机投影显示。
- 功能文档：`docs/features/track-history/README.md`（仓库内开发说明；旧笔记 `docs/features/track_history.md` 仅为跳转存根）
