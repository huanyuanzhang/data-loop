# 坐标系处理与 CameraInfo 标准化

## 方案

`/sensorparams` 现在拆成两条标准数据链，尽量不让 `ThreeDeeRender` 知道私有 schema 细节：

1. TF 链:
   - `calibrationConverter` 把 `calibration_msgs.msg.TransForms` 转成 `foxglove.FrameTransforms`
   - 直接透传 sensorParams 中的真实外参，不再对 lidar/radar 做恒等变换
2. CameraInfo 链:
   - `builtinTopicAliasFunctions` 根据现有图像 topic 自动派生标准 `/camera_info` alias
   - `sensorParamsCameraInfoConverter` 把 alias topic 上的 `/sensorparams` 消息转换成 `sensor_msgs/CameraInfo`
   - Image/Camera renderable 继续按原生 calibration topic 逻辑工作，不再额外解析 `/sensorparams`

另外，`MessagePipeline` 会对 `/sensorparams` 做隐藏订阅，避免低频消息在用户选中图像 topic 之前已经错过。

## 标定时间戳

消息解码入口统一处理业务时间：`common_header.timestamp_sec`，以及标定消息中的
`header.timestamp_sec`，会被转换为内部 `{ sec, nsec }` 并覆盖 `header.stamp`；没有顶层
`header` 的消息会在 decode 层补充一个标准消息头。原值保存在原消息头的 `originstamp`。
`calibrationConverter` 和 `sensorParamsCameraInfoConverter` 只读取归一化后的
`header.stamp`，不再各自解释业务时间字段。

## 点云坐标系处理

点云数据（LiDAR 原生 `sensor_msgs/PointCloud2`，以及 radarConverter 产出的雷达点云）坐标已经在
vehicle 坐标系下，但 `frame_id` 标注为传感器帧名。对齐方式：

- `pointCloudSourceTypeConverter`：`sensor_msgs.msg.PointCloud2` → `sensor_msgs/PointCloud2`
  （不同 schema 名触发 convertTo 机制），读取 `header.source_type`：
  - 包含 `"vehicle"`（如 `"vehicle_coord"`）→ 原地把 `header.frame_id` 写为 `"vehicle"`
  - 空 / 缺失 → 兼容存量数据，默认视为 vehicle 坐标系，写为 `"vehicle"`
  - 其他（如 `"sensor"`）→ 返回未定义，保留原始 frame_id 走真实 TF 链路
  - converter 返回 `undefined`，避免产出重复点云导致双渲染
- `radarConverter`：产出 PointCloud2 时按同样的 `source_type` 规则写死 `frame_id`（雷达 source_type 为空 → `"vehicle"`），并沿用源消息已经归一化的 `header.stamp`

这样点云直接声明在 `vehicle` 帧下渲染，不再依赖 `calibrationConverter` 的恒等变换 hack。

## TF 处理

- 所有传感器（camera / lidar / radar）均透传实时外参：
  - `translation = (x, y, z)`
  - `rotation = quat(yaw, pitch, roll)`，按 ZYX intrinsic Euler 顺序转换
  - `child_frame_id = frame_id`
- lidar/radar 不再输出恒等变换；点云已自声明 `vehicle` 帧，不会二次变换

## CameraInfo alias 规则

图像 topic 形如：

- `/data_interface/sensor/front_long_camera/image_jpg`
- `/data_interface/sensor/front_long_camera/image_h265compressed`

都会被 alias 成：

- `/data_interface/sensor/front_long_camera/camera_info`

同一相机的多个图像 topic 会折叠成一个 alias topic。converter 再用 alias topic 中的相机名
（这里是 `front_long_camera`）去 `camera_intrinsics[]` 里找对应内参，生成标准 `CameraInfo`。

`/data_interface/sensor/left_short_camera/image_h265compressed` 会匹配
`/data_interface/sensor/left_short_camera/camera_info`，并使用 `left_short_camera` 的内参。
当面板恢复了已保存的 image topic、alias 在稍后才进入 topic 列表时，面板会在 alias 出现后补做
一次自动选择；旧 layout 中直接保存的 `/sensorparams` 选择也会迁移到对应 alias。手动选择的其他
Calibration 不会被覆盖。

## 为什么要放到数据层

之前的做法是让 `ThreeDeeRender` 直接识别 `/sensorparams`，问题有三个：

1. 图像模式、3D 相机、Calibration 下拉框都要各自加一套私有 schema 分支
2. `/sensorparams` 低频时，用户晚一点切换 topic 会拿不到之前的标定消息
3. 渲染层需要知道"如何从 topic/frame_id 推导内参"的业务细节，边界不清晰

现在改成 alias + converter 后：

1. 渲染层只继续消费标准 `sensor_msgs/CameraInfo`
2. 低频缓存放到 MessagePipeline，所有面板共享
3. `/sensorparams` 的 topic 命名和内参映射逻辑集中在一处维护

## 已移除的渲染层特殊处理

| 位置 | 移除内容 |
|---|---|
| `Images.ts` / `ImageMode.ts` / `MessageHandler.ts` | 直接订阅 `/sensorparams`、按 `frame_id` 手动提取内参 |
| `Cameras.ts` | 直接把一个 `/sensorparams` 渲染成多路 camera frustum |

## 已知坑

- `pointCloudSourceTypeConverter` 原地修改原始消息并返回 `undefined`，依赖 converter 执行顺序
  先于 unconverted 消息分发（当前管线保证此顺序）。若未来管线改为先分发原始消息再跑
  converter，需要改为返回新消息并抑制原始订阅。
- 空 `source_type` 默认视为 vehicle 坐标系，仅对当前录包数据成立；若上游新增真正的
  传感器坐标系点云（source_type 非 vehicle），需在 `getFrameIdForSourceType` 中补充映射。

> 产品思考见 [design.md](./design.md)
