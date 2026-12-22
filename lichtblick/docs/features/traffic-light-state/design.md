# 红绿灯状态层设计

> 技术实现见 [README.md](./README.md)

当前仓库里 stop line 几何已经明确落在 `/perception/em/lanes.lane_info[]`。但红绿灯状态不是几何问题，而是“当前车道此刻对应哪盏灯、灯色是什么”的匹配问题。

`hmi_bridge.cpp` 给出的稳定口径是：

1. 从 `/localization/output.global_localize_result.lane_level.lane_id` 取当前定位所在的 HD lane id
2. 在 `/perception/em/lanes.lane_info[].hdmap_lane_data[*].lane_id` 中找到包含这个定位 lane id 的那条 `lane_info`
3. 取该 `lane_info` 关联的整组 `hdmap_lane_data[*].lane_id`
4. 遍历 `/perception/nn/tlr.objects[*]`
5. 若 `objects[*].box3d.version` 字符串包含任一命中的 HD lane id，则采用该对象的 `type.type` 作为当前灯色

这样拆的好处：

- 灯色来源直接，避免把几何层和状态层混为一谈
- lane 归属逻辑与现网 `hmi_bridge` 一致，便于和车端行为对齐
- 后续即使 stop line 几何来源调整，灯态匹配逻辑仍可单独维护

边界：

- `box3d.version` 是字符串包含匹配，依赖上游 lane id 编码格式稳定
- `/map_mark_info` 只能补充 `distance / warning_state`，不能单独决定 3D 落点
- 如果同时命中多盏灯，需要定义优先级；当前先沿用 `hmi_bridge.cpp` 的“命中即取色”口径
