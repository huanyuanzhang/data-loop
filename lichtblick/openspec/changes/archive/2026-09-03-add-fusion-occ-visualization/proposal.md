## Why

`/perception/nn/fusion_occ` 与 `/perception/em/inner/obstacles` 共用
`perception_em_msgs.msg.SensorFrameMessage`，但前者只发布融合占用跟踪目标，核心几何是
三维 polygon、速度和 track ID。现有按传感器来源渲染的 SensorFrame 路径会把该 topic
错误地按 LiDAR/Radar/generic 目标处理，不能准确表达 Fusion OCC 的数据语义。

## What Changes

- 为精确 topic `/perception/nn/fusion_occ` 增加 `SensorFrameMessage` 专用渲染分支。
- 该分支仅消费 `frame.tracked_objects`，为每个对象绘制闭合 polygon、速度方向箭头和
  `track_id` 标签。
- 为 Fusion OCC 使用独立的 `fusion_occ/{polygon,velocity,label}` namespace，支持在 3D
  面板中独立控制可见性。
- 将专用分支置于既有 SensorFrame 多来源缓存之前，确保它不使用或影响
  `/perception/em/inner/obstacles` 的 source cache、Radar slot 与 TTL 删除策略。

## Capabilities

### New Capabilities

- `perception-3d-visualization`: 在现有感知 3D 可视化能力中增加 Fusion OCC 跟踪对象的
  polygon、速度方向和 ID 渲染。

### Modified Capabilities

- 无。

## Impact

- 影响 `packages/suite-base/src/messageConverters/obstacleConverters.ts` 中的
  `sensorFrameMessageConverter`。
- 增加该 converter 的定向回归测试，验证 Fusion OCC 与 inner SensorFrame 渲染及超时状态互不干扰。
- 不引入第三方依赖、不改消息 schema、不改外部 API。

## Documentation Target

更新现有长期文档目录 `docs/features/perception-3d-visualization/`：
`README.md`、`design.md`、`impl.md`、`messages/SensorFrameMessage.md`，并更新
`docs/INDEX.md` 中该 feature 的范围和更新时间。长期文档必须记录精确 topic 分流、独立
namespace、只读取 tracked_objects 以及与 inner 缓存/TTL 隔离的验收标准。
