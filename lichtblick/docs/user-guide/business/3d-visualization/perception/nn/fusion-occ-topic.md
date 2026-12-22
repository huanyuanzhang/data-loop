---
title: Fusion OCC
sidebar_topic: /perception/nn/fusion_occ
order: 105
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/messageConverters/coordinateFrames.ts
  - packages/suite-base/src/util/messageTime.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TopicMarkers.ts
ai:
  capabilities:
    - topic.list
    - topic.schema
    - panel.settings.set
last_updated: 2026-09-15
---

# Fusion OCC（/perception/nn/fusion_occ）

保持 `ego_model`，手动打开 `/perception/nn/fusion_occ`。该 topic 当前不在默认布局中，截图暂使用站位图，正式截图需展开 `polygon`、`velocity`、`label` 和图例详情。

![Fusion OCC 3D 截图站位](../../../../images/nn_fussion_occ.png)

## 功能是什么

Fusion OCC 是融合跟踪结果的俯视轮廓显示，不绘制普通 3D box。输入 schema 是
`perception_em_msgs.msg.SensorFrameMessage`，但只有精确 topic
`/perception/nn/fusion_occ` 才进入该专用分支；topic 名称可缺少前导 `/`，转换器会先标准化后再判断。

该分支只读取 `frame.objects`，不会读取同一消息中的 `detected_objects` 或 `tracked_objects`，也不解析普通障碍物的 `type/sub_type`。它每帧输出当前 topic 的完整快照，不参与 `/perception/em/inner/obstacles` 的多来源缓存、marker identity map、Radar 槽位或 TTL 回收。

## 入口与图层

在 3D 面板的 Topics 中添加或打开 `/perception/nn/fusion_occ`，再按需控制三个 namespace：

| 图层     | namespace             | 默认表达                 |
| -------- | --------------------- | ------------------------ |
| 占用轮廓 | `fusion_occ/polygon`  | 高亮蓝色线条             |
| 速度箭头 | `fusion_occ/velocity` | 橙色箭头；低速目标不输出 |
| ID 标签  | `fusion_occ/label`    | 亮黄色 `#<id>` 文本      |

该 topic 当前没有 bundled 默认布局项；如果 Topics 中没有它，需要先确认录包中存在对应 schema/topic，再通过添加 topic 或恢复后手动打开。

### 字段到图元的渲染逻辑

每个 `frame.objects[i]` 独立处理，marker ID 使用数组下标 `i`：

- `polygon`：有效点不少于 3 个时输出闭合 `LINE_STRIP`（首点会追加到末尾，保留每个点的原始 `z`）；恰好 2 个有效点时降级为宽度 `0.3` 的开放折线；少于 2 个有效点不输出轮廓。
- `velocity`：必须同时有有限的 `center` 和 `velocity`。只使用 `velocity.x/y` 计算二维速度，`speed < 0.1 m/s` 不输出箭头；否则从 `center` 出发，长度为 `clamp(speed×0.45, 0.35, 4)m`，终点的 `z` 保持为 `center.z`，`velocity.z` 不参与方向和长度。
- `label`：标签锚点优先使用 `center`，缺失时回退到第一个有效 polygon 点；两者都缺失时不输出标签。文本 ID 按 `track_id → id → 数组下标` 回退，格式为 `#<id>`，使用面向相机的固定屏幕字号 12px。
- center、velocity 或 polygon 点的任一分量不是有限数时，该向量/点整体视为缺失，不会把 `NaN` 或 `Infinity` 送入 3D marker。

图例中该 topic 显示为 `Fusion OCC`：`占用多边形` 为高亮蓝色线条，`速度箭头` 为橙色箭头，`ID 标签` 为亮黄色文本。图例颜色与实际 marker 共用同一组颜色常量，只描述当前 topic 的三个 namespace，不使用 Inner 障碍物的按类型分类色。

该分支每帧在同一数组中先发 topic 级 `DELETEALL`，再发当前所有 marker。因此空 `objects` 会清掉上一帧；它没有 TTL，也不会因 Inner topic 的刷新或删除而改变。

## 坐标系与时间

converter 将输出 marker 的 `frame_id` 固定归一化为 `vehicle`，因此 polygon、center 和 velocity 必须已经处于车身坐标语义；如果当前 3D 面板的固定坐标系无法通过 TF 连接到 `vehicle`，图层可能有消息但画布不可见。marker 时间使用播放器提供的有效事件时间；事件时间无效或缺失时回退到 playback receive time。

## 展示逻辑与“为什么看不到”

按以下顺序排查：

1. **没有 topic 条目**：确认录包包含 `perception_em_msgs.msg.SensorFrameMessage`，且 topic 名为 `/perception/nn/fusion_occ`；同 schema 的 Inner topic 不会走 Fusion OCC 分支。
2. **只有图例、没有几何**：图例来自 topic 映射，不代表当前帧一定有有效对象。检查 `frame.objects` 是否为空，并确认 `polygon`、`velocity`、`label` 三个 namespace 的开关。
3. **只有轮廓没有箭头**：对象缺少有限 `center`/`velocity`，或二维速度低于 `0.1 m/s`；这是预期行为。
4. **只有箭头/标签没有轮廓**：polygon 有效点不足 2 个，或点包含非有限分量；两点只能显示开放折线，不会形成闭合区域。
5. **只有部分对象有标签**：该对象同时缺少有限 `center` 和有效 polygon 首点，无法建立标签锚点。
6. **整体偏移或完全不可见**：检查固定坐标系、`vehicle` 的 TF、消息时间是否落在当前播放时间附近；该分支不会使用 `sensor_id` 或 `frame.sensor_info.frame_id` 做来源坐标判断。

技术实现细节见 `docs/features/perception-3d-visualization/impl.md` 的 Fusion OCC 专用渲染章节。
