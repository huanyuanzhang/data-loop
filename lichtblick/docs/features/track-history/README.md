---
status: done
owner: AI
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrackHistory.ts
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts
  - packages/suite-base/src/panels/ThreeDeeRender/boardTopics.ts
  - packages/suite-web/public/autodrive-layouts.json
last_updated: 2026-10-13
---

# 历史轨迹点

> 用户帮助文档：[track-history 使用说明](../../user-guide/business/3d-visualization/perception/em/track-history.md)

3D 面板中的本车与领航车历史轨迹，支持 3D 透视和 2D 正交视角。自车使用白色 `SPHERE_LIST`，领航车使用红色 `SPHERE_LIST`；两者均显示最近 50m，渲染高度固定为 1.5m，点径为 0.3m，以减少画面遮挡并保持离散点间隙。
三个默认 3D 面板均将 synthetic topic `track_history` 设为可见。

```text
活动板 localization/output ───────┐
/psc/state_output ─────────────────┼─► TrackHistory ─► track_history MarkerArray
活动板 predictionleadervehicle ────────┘                 ├─ ego_vehicle_path/1
                                                          └─ lead_vehicle_path/2
```

| 决策         | 选择                        | 原因                                                |
| ------------ | --------------------------- | --------------------------------------------------- |
| 自车数据范围 | 当前板卡 localization topic | 排除另一块板和 V2V 定位，防止其他车辆位置混入轨迹   |
| 前车选择     | `99990 + vehicle_pos - 1`   | 对齐 C++ `planning_debug_tool` 的唯一领航车选择规则 |
| 历史上限     | 最近 50m，最小间隔 0.5m     | 对齐 C++ 行为并控制 marker 大小                     |
| Marker 更新  | 固定 ID 覆盖、失效定向删除  | 避免逐帧 `DELETEALL` 造成闪动                       |
| 点图元       | 实例化 `SPHERE_LIST`        | 世界尺寸在透视与正交视角中均有效，复用现有渲染与拾取 |

> 产品思考见 [design.md](./design.md) · 实现细节见 [impl.md](./impl.md)
