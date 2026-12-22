# 历史轨迹点：实现细节

> 功能入口见 [README.md](./README.md)

## 数据流与坐标

1. 当前板卡的 `/localization/output` 或 `/slave/localization/output` 的 `local_localize_result.position` 写入自车 local 历史。
2. `/psc/state_output` 的 `self_state.vehicle_pos` 计算目标 ID：`99990 + vehicle_pos - 1`。
3. 当前板卡的 predictionleadervehicle topic 仅记录该 ID 的 `prediction_trajectory[0].trajectory[0].path_point`。
4. 前车 `path_point` 使用该消息的 `local_localize_state` 从 vehicle 转 local；满足 C++ 条件时沿 heading 前移 2.535m。
5. 绘制前把所有 local 点转到当前 vehicle 坐标；输出高度为 `z=1.5`，`SPHERE_LIST` 的三轴直径均为 `0.3m`，`frame_locked=false`。点径独立于 0.5m 的最小采样间隔。复用 `RenderableSphereList` 的共享球几何与 `DynamicInstancedMesh`，每条轨迹使用一个实例化 mesh；相机投影自然处理透视距离、正交缩放和视口变化。

## 生命周期与裁剪

- 相邻采样点距离不足 0.5m 时不写入。
- 新点写入后从末尾向前累计距离，删除 50m 之前的点。
- 领航车目标变更、车队位置变更或目标消失时清空前车历史。
- 全局板卡模式切换时清空主车和领航车历史，等待新板卡输入重建。
- `ego_vehicle_path/1` 和 `lead_vehicle_path/2` 通过 ADD 覆盖；前车失效仅 DELETE 自己的 marker。

## 已知坑

- 不要把 `/v2v/localization/output` 写入自车历史，否则会形成多条错误轨迹。
- 不要用 `perception_obstacle.position` 代替前车历史的 `path_point`；前者是前车模型位置，不是 C++ 历史采样数据源。
- 不要发送每帧 `DELETEALL` 或设置 `frame_locked=true`，两者都会造成明显闪动或偏移。
- 不要改回 `POINTS`：Three.js 的 `PointsMaterial.sizeAttenuation` 只在透视相机下生效，正交视角会把 `scale.x=0.5` 当作约半个像素。球列表沿用相同 namespace、ID、颜色与点位置，图例仍使用离散点形状。

## 相关速度渐变

规划轨迹的速度渐变与历史轨迹相互独立，实现在 `markerHelpers.ts`：`speedToTrajectoryColor()` 使用 995 色色板，映射为 `rate = 1 - speed / 28`，透明度为 0.5。
