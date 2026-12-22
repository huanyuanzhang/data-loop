# 坐标系处理 — 产品思考

## 解决了什么问题

Apollo 录包数据中点云坐标系的标注不一致：点云坐标在车身系，但 `frame_id` 标注为传感器帧名。
3D 渲染器按标准 TF 链路变换后，车身系点云被双变换，出现路面悬浮、多 LiDAR 错位等问题。

## 演变过程

1. **早期方案（已废弃）**：`pointCloudFixupConverter` 用 CalibrationStore 缓存的外参对点云做
   逆变换（vehicle → sensor），把点云坐标打回传感器系后走真实 TF 链路。代价是需要共享状态、
   逆变换逐点计算，且依赖 sensorParam 先于点云到达。
2. **恒等变换方案（已废弃）**：`calibrationConverter` 对 lidar/radar 输出 `sensor frame ≡ vehicle frame`
   的单位变换，渲染器应用恒等变换后不做额外偏移。简单但把"数据已经对齐"这个事实硬编码进 TF，
   丢失了真实外参，且点云本身没有正确处理（frame_id 仍是传感器名）。
3. **当前方案：点云自声明坐标系**：点云 convert 直接按 `header.source_type` 把 `frame_id` 写死为
   `vehicle`（`vehicle_coord` → `vehicle`，空值兼容默认 `vehicle`）。`calibrationConverter` 恢复
   透传真实外参，不再做任何点云相关的额外处理。

## 为什么选择 source_type 方案

- 点云数据本来就在 vehicle 坐标系，直接在消息层声明正确 frame_id 是最符合语义的做法
- 不再依赖 TF 恒等变换这种"骗过渲染器"的手段，TF 树保留真实传感器外参，为后续 LiDAR-camera
  投影等场景留出空间
- 空 `source_type` 默认 `vehicle` 兼容存量录包，无需改录包侧

## 局限与方向

- **局限**：`source_type` 为空时默认按 vehicle 处理，若上游新增真正传感器系点云需补充映射；
  原地改写 frame_id 依赖 converter 执行顺序先于原始消息分发。
- **局限**：Radar 的 `obj_id`、`obj_dyn_class`、`acc`、`heading` 等字段未编入 PointCloud2，
  仅在点击细节面板可查看，无法用于着色或批量过滤。
- **方向**：长期看，录包端应在写数据时正确标注坐标系，从源头消除不一致。