# NN 传感器诊断布局实现

> 产品思考见 [design.md](design.md)

## 布局

`packages/suite-web/public/autodrive-layouts.json` 新增了 `NN Monitor` Tab：

- `3D!nnMonitor3d`：开启 NN 感知 topic、三路 lidar、三路 radar 和 `/perception/em/obstacles`。
- `/perception/nn/avm_edge`：默认开启，使用 `LaneLines` converter 的 points-only AVM 分支；旧 `/perception/nn/avm` 已废弃。
- `SensorFrequency!nnMonitorFrequency`：默认 5 秒滚动窗口、每个 topic 最多保留 240 个采样点。
- `RawMessages!nnMonitorLidarTimestamp`：配置为 `/data_interface/sensor/front_long_lidar/pointcloud.header.stamp`。

`fond` 和 `fuod` 都保留在默认 3D topic 配置中，以兼容文档中的命名和现有布局中的命名。真实数据源只会显示实际存在的 topic。

频率面板只订阅固定的 17 个传感器 topic：9 路 `image_h265compressed` camera、3 路 lidar pointcloud 和 5 路 radar。其他名称包含 `camera`、`lidar` 或 `radar` 的 topic 不会进入频率图。

## 频率数据流

```text
activeData.topics
  → 按固定白名单筛选 9 路 camera、3 路 lidar、5 路 radar
  → MessagePipeline setSubscriptions(fields=[header])
  → activeData.messages 的 receiveTime
  → 5 秒滚动窗口
  → Chart.js line datasets
```

静态回放使用 `preloadType: full`，实时数据使用 `partial`。发生 seek 时根据 `lastSeekTime` 清空缓存，避免新旧时间轴混在一起。频率统计只订阅 `header` 字段，不加载完整点云消息。

核心计算在 `SensorFrequency/frequency.ts`，并覆盖正常采样、窗口淘汰、采样点上限和乱序时间戳四种情况。

## 3D 网格

`Grids` 使用 `divisions` 控制距离圆数量，数量为网格分割数的一半（至少 1 个）。圆按网格范围等距生成，最外圈与网格边界内切；每个圆由 96 段线段组成，并放在 `z=0.01` 避免与网格线重合闪烁。

## NN 颜色

`perception_nn_msgs.msg.Objects` converter 对包含 `fu25d` 的 topic 使用固定橙色，并添加 `[FU25D]` 标签前缀。已有 `fuod`、`lod` 的颜色和标签策略保持不变。

## 维护注意

- 频率面板使用固定 topic 白名单；车型 topic 发生变化时，需要同步更新 `SensorFrequency/index.tsx` 中的 `SENSOR_FREQUENCY_TOPIC_KINDS`。
- 右下 Raw Messages 依赖消息存在 `header.stamp`；缺失时面板会显示空值或按原始消息结构展示。
- 频率面板使用固定 Chart.js canvas，更新 dataset 时复用实例，卸载时销毁实例。
