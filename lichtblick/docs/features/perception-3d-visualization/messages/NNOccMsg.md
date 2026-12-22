# NN OCC

> 技术实现见 [../README.md](../README.md) 和 [../impl.md](../impl.md)

## 消息来源

- ROS message: `nn_occ_package/msg/NNOccMsg.msg`
- Proto: `proto/interface_msgs/perception_nn_msgs/proto/NNOccMsg.proto`
- Schema: `perception_nn_msgs/NNOccMsg` 及其 ROS2/Protobuf 命名变体

## 展示策略

`NNOccMsg` 是神经网络输出的 3D occupancy 体素，不使用现有 2D `OccupancyGrid` 图层。3D Panel 使用单个共享 `BoxGeometry` 和实例化 mesh 显示 voxel：

| 状态         | 默认颜色             | 默认显示 |
| ------------ | -------------------- | -------- |
| unknown      | 灰色                 | 关闭     |
| free         | 蓝色                 | 关闭     |
| ground       | 灰色                 | 关闭     |
| occupied     | 橙色                 | 开启     |
| obstacle     | 橙色                 | 开启     |
| curb         | 黄色                 | 开启     |
| wall         | 洋红                 | 开启     |
| vegetation   | 绿色                 | 开启     |
| 其他语义状态 | 按语义 ID 或紫色回退 | 开启     |

Sparse payload 优先读取 `sparse.voxels`；dense payload 读取 `dense.occ_state`。着色优先级为 `semantic_id`、`surface_type`、occupancy state/type。按照 `OccSparseVoxel` 协议，`voxel_type=1` 是 ground，`voxel_type=2` 是 occupied；sparse voxel 缺少 `voxel_type` 或 type 为 0 时直接跳过，ground 默认隐藏，occupied 默认显示。type 色带保留 ground 灰色、occupied 橙色，并为后续 type 预留更多稳定颜色。voxel 尺寸优先按 `(x/y/z_max_m - x/y/z_min_m) / (nx/ny/nz)` 推导，缺少范围时才使用 `voxel_size_m`；中心按 `origin + (index + 0.5) * voxel_size` 计算。`frame_id` 在该协议中只是消息/模型名称，不作为坐标系使用；OCC 始终按车身坐标系 `vehicle` 渲染。

## 已知限制

- `Dense3DPayload` 的 `bytes` 字段没有携带 dtype，当前按每 voxel 一个 `uint8` state 处理，概率支持每 voxel 一个 `uint8` 或 little-endian `float32`。
- `compression != COMPRESSION_NONE` 当前会在 Topic 错误中提示，不会尝试猜测压缩格式。
- `maxVoxels` 默认值为 `200000`，设置上限为 `320000`，对应示例 dense 网格 `160 x 80 x 25`；sparse 实例容量按实际渲染数量动态扩容。
- sparse 会剔除同类型六邻居齐全的内部 voxel；这只减少不可见内部几何，不改变边界 voxel 的 type 和颜色。
- 体素数量超过图层的 `maxVoxels` 时只显示前 `maxVoxels` 个满足过滤条件的体素。

## 图层设置

- `Show free voxels`
- `Show unknown voxels`
- sparse payload 会为已发现的每个 type 自动创建显示开关；ground/type1 默认关闭，occupied/type2 和后续新 type 默认开启
- `Object filter`：与 FUOD 相同的字段、比较符和阈值控件；常用 sparse 路径为 `sparse.voxels[:].voxel_score`，dense 路径为 `dense.occ_prob[:]`
- `Max voxels`
- `Opacity`
- `Frame lock`
