# 红绿灯状态层实现

> 功能概览见 [README.md](./README.md) · 产品思考见 [design.md](./design.md)

## 输入 topic

- `/localization/output`
- `/perception/em/lanes`
- `/perception/nn/tlr`

## 目标输出

独立 synthetic topic:

- `traffic_light_state`
- namespace: `traffic_light`
- namespace: `traffic_light_info`

默认 layout 中：

- `traffic_light` 打开
- `traffic_light_info` 默认隐藏

## 匹配链路

按 `hmi_bridge.cpp` 当前逻辑：

1. 读取 `localization.global_localize_result.lane_level.lane_id`，记为 `locate_hd_lane_id`
2. 遍历 `em_lanes.lane_info[]`
3. 在每条 `lane_info.hdmap_lane_data[*].lane_id` 中查找是否包含 `locate_hd_lane_id`
4. 一旦命中，收集该 `lane_info` 下全部 `hdmap_lane_data[*].lane_id`
5. 遍历 `tlr.objects[*]`
6. 若 `objects[*].box3d.version` 字符串包含任一收集到的 lane id，则该对象视为当前车道红绿灯
7. 取 `objects[*].type.type` 映射颜色：
   - `0 -> red`
   - `1 -> green`
   - `2 -> yellow`
   - 其他 -> unknown

## 当前实现

代码入口：

- `packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficLights.ts`
- `packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficControlAnchors.ts`
- `packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficControlShared.ts`
- `packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts`
- `packages/suite-web/public/autodrive-layouts.json`

渲染逻辑：

- `TrafficControlAnchors.ts` 直接订阅原始 `/perception/em/lanes`
- 它会在 `lane_info[]` 里扫描 `roadmark_type=5`，重建 stop line anchor，并发布为 synthetic topic `traffic_light_anchors`
- `TrafficLights.ts` 只订阅 `/localization/output` 和 `/perception/nn/tlr`，并从 `TrafficControlAnchors` 读取 `traffic_light_anchors`
- 每帧根据最近消息重建 marker array
- 位置锚点最终来自独立 synthetic topic `traffic_light_anchors`
- 红绿灯颜色来自 `/perception/nn/tlr.objects[*].type.type`
- marker 通过 synthetic topic `traffic_light_state` 注入 `Markers` renderable

暂停时切换其他 topic 会触发播放器 seek/backfill 和 Renderer 全局清场。红绿灯与共享
`TrafficControlAnchors` 在 `removeAllRenderables()` 中保留最近的原始输入，只重置发布签名，
下一帧即可重建被 `Markers` 清掉的 synthetic marker。向后 seek 时，receive time 晚于
`currentTime` 的 localization、TLR 和 EM lanes 缓存不会参与重建，等待 backfill 用目标时刻
之前的消息替换；TLR 原有的 `0.5s` 超时规则保持不变。

全局板卡切换不是普通 seek：当前没有为该扩展确认完整的从板 lanes/TLR 输入链，因此切板时
清除 localization 和 TLR 缓存，不把主板红绿灯状态恢复到从板视图。

图层形态：

- `traffic_light`: stop line 上方的球体
- `traffic_light_info`: `RED / GREEN / YELLOW` 文本

## 为什么现在改成直接读原始 `EmLanes`

这次修正里暴露出的核心问题是：

- 3D 面板对 `/perception/em/lanes` 会同时收到原始 `EmLanes` 和同 topic 下 converter 产出的 `MarkerArray`
- `type:"topic"` 订阅如果不做区分，后到的 converted payload 会把前面的原始 `lane_info[]` 覆盖掉

因此 `TrafficControlAnchors.ts` 现在的做法是：

- 继续只订阅 `/perception/em/lanes`
- 但只接受带 `lane_info/lane_mark/...` 的原始 `EmLanes`
- 忽略同 topic 下 converted `MarkerArray`
- 然后直接从 `lane_info[]` 重建 `traffic_light_anchors`

这样既不需要改 MessagePipeline，也能把 `/perception/em/lanes` 的显示开关、namespace 配置和状态层渲染链路拆开，并保持 stop line 几何和 3D 中实际显示结果一致。

## `map_mark_info` 的作用

当前 3D 实现未接 `/map_mark_info`。

原因：

- 该消息不提供几何位置
- 当前图层只需要状态真值和落点锚点
- 距离/阶段信息更适合后续 overlay 或附加文本
