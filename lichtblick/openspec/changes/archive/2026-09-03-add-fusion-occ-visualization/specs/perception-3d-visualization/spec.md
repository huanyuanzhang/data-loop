## Purpose

在现有感知 3D 可视化中为 Fusion OCC 跟踪结果提供与其 polygon 和速度语义一致的显示，且不改变其他共用消息 schema 的 topic 行为。

## ADDED Requirements

### Requirement: Fusion OCC topic 的专用目标显示

系统 SHALL 仅对 `/perception/nn/fusion_occ` 的
`perception_em_msgs.msg.SensorFrameMessage` 应用 Fusion OCC 显示语义。系统 MUST 仅使用
`frame.tracked_objects` 生成该 topic 的目标显示；每个有效目标 MUST 显示闭合 polygon 轮廓、
以二维速度方向表示的箭头，以及可辨识的跟踪 ID 标签。polygon、速度和标签 MUST 分别使用
`fusion_occ/polygon`、`fusion_occ/velocity` 和 `fusion_occ/label` namespace，以供用户独立控制。

#### Scenario: 渲染完整 Fusion OCC 跟踪目标
- **WHEN** `/perception/nn/fusion_occ` 收到含 track_id、center、非零 velocity 和至少三个 polygon 点的消息
- **THEN** 3D 面板在 vehicle 坐标系中显示该目标的闭合 polygon、沿 velocity x/y 方向的箭头和包含 track_id 的标签

#### Scenario: 忽略非 tracked object 数组
- **WHEN** `/perception/nn/fusion_occ` 同时含 detected_objects、objects 与 tracked_objects
- **THEN** 仅 tracked_objects 中的对象产生 Fusion OCC marker

#### Scenario: 不完整几何的安全降级
- **WHEN** Fusion OCC 跟踪目标缺少三个 polygon 点或速度接近零
- **THEN** 系统不产生无效闭合轮廓或零长度速度箭头，并继续显示可用的 ID 与其余有效几何

### Requirement: 与其他 SensorFrame topic 的运行时隔离

系统 MUST 保持除 `/perception/nn/fusion_occ` 之外的 `SensorFrameMessage` topic 的既有渲染语义。Fusion OCC 的 marker 更新、删除和存活时间 MUST 不读取、更新或删除
`/perception/em/inner/obstacles` 的多来源缓存、Radar slot 或 TTL 状态，反之亦然。

#### Scenario: inner topic 保持原有多源显示
- **WHEN** `/perception/em/inner/obstacles` 收到 SensorFrameMessage
- **THEN** 系统继续按既有 LiDAR、Radar、LOD、FUOD 与 generic 来源策略渲染，不产生 fusion_occ namespace

#### Scenario: 两个 topic 的超时状态互不影响
- **WHEN** Fusion OCC 与 inner obstacles 在相邻播放时间到达，随后仅其中一个 topic 继续更新
- **THEN** 另一个 topic 的 marker 不会被该 topic 的更新或 TTL 删除操作移除
