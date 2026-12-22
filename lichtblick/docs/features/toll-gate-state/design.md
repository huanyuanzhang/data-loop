# 抬杆状态层设计

> 技术实现见 [README.md](./README.md)

抬杆状态和红绿灯类似，属于“状态层”而不是“几何层”。

当前可直接复用的状态真值已经在 `/perception/nn/tan`：

- `toll_gate.barrier_arm_visible`
- `toll_gate.barrier_arm_raised`

这意味着前端不需要从 stop line 或 map 信息里反推抬杆开闭，只需要决定：

- 如何展示状态
- 该状态贴在哪个已有几何附近
- 是否需要再叠加 `/map_mark_info` 的距离/阶段信息

推荐把抬杆状态拆成独立 feature 的原因：

- 它和 stop line 几何没有一一绑定关系
- 它和收费站距离提示是两个维度：一个是“杆子抬没抬”，一个是“离收费站还有多远”
- 后续如果需要画收费站杆体、状态 icon、颜色覆盖或 overlay，都应在这一层独立演进

边界：

- `/map_mark_info` 只提供 `toll_warning_state / toll_distance`
- 它不能单独决定杆体落点
- 如果后续要在 3D 里给抬杆找位置，仍需要复用 stop line 或 lane 几何作为锚点
