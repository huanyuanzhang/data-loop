# 抬杆状态层实现

> 产品思考见 [design.md](./design.md)

## 输入 topic

- `/perception/nn/tan`
- `/perception/em/lanes`

## 目标输出

独立 synthetic topic:

- `toll_gate_state`
- namespace: `toll_gate`
- namespace: `toll_gate_info`

默认 layout 中：

- `toll_gate` 打开
- `toll_gate_info` 默认打开

## 状态字段

直接来自 `TollAccess.toll_gate`：

- `barrier_arm_visible`
- `barrier_arm_raised`

推荐的状态语义：

- `visible=0`：不渲染
- `visible=1 && raised=0`：closed
- `visible=1 && raised=1`：open

## 当前实现

代码入口：

- `packages/suite-base/src/panels/ThreeDeeRender/renderables/TollGates.ts`
- `packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficControlAnchors.ts`
- `packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficControlShared.ts`
- `packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts`
- `packages/suite-web/public/autodrive-layouts.json`

渲染逻辑：

- `TrafficControlAnchors.ts` 直接订阅原始 `/perception/em/lanes`
- 它会在 `lane_info[]` 里扫描 `roadmark_type=301`，重建收费杆 anchor，并发布为 synthetic topic `toll_gate_anchors`
- `TollGates.ts` 只订阅 `/perception/nn/tan`，并从 `TrafficControlAnchors` 读取 `toll_gate_anchors`
- 锚点最终来自独立 synthetic topic `toll_gate_anchors`
- `visible=1 && raised=0` 绘制横向红色杆体
- `visible=1 && raised=1` 绘制竖向绿色杆体
- 额外输出默认可见的 `TOLL_GATE OPEN / CLOSED` 文本
- `visible != 1` 时不再绘制灰色 `UNKNOWN` 杆体或文本
- 最终显示不再通过 `Markers.addMarkerArray(...)`，而是由 `TopicEntities` 直接维护 `SceneEntity`

暂停时切换其他 topic 引发全局清场后，`TollGates` 和共享 `TrafficControlAnchors` 保留最近
的 TAN/EM lanes 输入并在下一帧重建实体，避免 synthetic 图层因无新消息而永久空白。向后
seek 时，receive time 晚于 `currentTime` 的缓存会被拒绝，等待目标时刻的 backfill；
`barrier_arm_visible != 1` 仍按产品语义不绘制杆体。

## 当前实现细节

实现里有一个关键坑：

- 3D 面板对 `/perception/em/lanes` 会同时收到原始 `EmLanes` 和同 topic 下 converter 产出的 `MarkerArray`
- `type:"topic"` 订阅如果不做区分，后到的 converted payload 会把前面的原始 `lane_info[]` 覆盖掉
- `TrafficControlAnchors.ts` 现在只接受带 `lane_info/lane_mark/...` 的原始 `EmLanes`，会忽略 converted payload

在这个前提下，当前链路是：

- `TrafficControlAnchors.ts` 直接从原始 `lane_info[]` 重建收费杆 anchor
- `TollGates.ts` 只消费 `toll_gate_anchors + /perception/nn/tan`
- 杆体和文本最终改为 `TopicEntities` 直接渲染，不再回写到 marker 管线

这样做的收益是：

- 不改 MessagePipeline
- 不重复写一份 stop line / roadmark 投影逻辑
- 避免同 topic 下 converted `MarkerArray` 把原始 `EmLanes` 顶掉
- 不再受 `/perception/em/lanes` 本身显示开关和 namespace 配置影响
- 不再受 marker 管线里 `/perception/em/obstacles` 等其他 marker topic 的显示链路影响
- 3D 里的收费杆锚点和 `em/lanes` 已经产出的几何保持一致

## `map_mark_info` 的作用

当前 3D 实现未接 `/map_mark_info`。

原因：

- 该消息不提供杆体几何
- 现阶段抬杆开闭已经可直接由 `/perception/nn/tan` 决定
- 距离和阶段更适合后续 overlay 增强
