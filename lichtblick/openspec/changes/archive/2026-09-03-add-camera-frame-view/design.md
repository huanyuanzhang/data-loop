## Context

见 [proposal.md](proposal.md) 的动机。当前 `followTf` 只决定渲染参考系，`CameraStateSettings` 用同一套球面轨道参数生成视点；`follow-pose` 只清除附加的相对运动补偿，并不把观察相机放到选择传感器帧的原点。`/sensorparam` 已通过消息转换提供 CameraInfo（包括 `header.frame_id`）和 FrameTransforms，因此相机帧身份、TF 与内参都在浏览器侧可获得。

## Goals / Non-Goals

**Goals:**

- 在不依赖动态车体 TF 的前提下，使传感器帧的选择立即形成可辨识的、与该帧姿态一致的观察视图。
- 把“显示参考系”和“观察方式”建模为两个可解释、可持久化的设置。
- 对未标定、延迟标定或异常标定保持稳定、可回退的行为。

**Non-Goals:**

- 不把 3D 面板变成逐像素相机图像渲染器，也不替代 Image 面板。
- 不新增 LocalizeOutput 到动态 TF 的转换，不改变点云的 `source_type` 坐标约定。
- 不以 frame id 的前缀/后缀推测任何传感器类别；传感器子帧统一提供帧原点视图，根帧继续使用 orbit。
- 不在本变更中自动勾选 3D topic 或改变默认布局内容。

## Decisions

### 视图模式独立于显示坐标系，并仅对用户当前会话自动建议传感器视角

新增持久化枚举 `orbit | camera-frame`（后者表示传感器帧视图），默认值为 `orbit`，从而保证历史布局完全兼容。首次从根帧切到 TF 子传感器帧时将当前会话切到 `camera-frame`；有 CameraInfo 的帧采用前向第一人称，没有 CameraInfo 的环状传感器采用原点中心俯视。用户的显式 `orbit` 选择优先，后续选帧不再强制改写该选择。

备选方案是把所有 `followTf` 选择无条件改为第一人称。该方案会错误处理 vehicle/root 和无父节点的普通 TF，也会破坏原有专业用户工作流，因此不采用。另一备选是只新增按钮、不自动切换；它无法解决用户当前从下拉框切传感器帧时没有任何体感的问题。

### 用 CameraInfo 作为相机帧唯一身份来源，并在渲染器集中维护轻量索引

新增一个仅在 3D 模式激活的相机视角扩展/服务，订阅现有 CameraInfo/CameraCalibration schema，归一化后按 `header.frame_id` 缓存最新有效标定并通知相机控制器。它不依赖 Cameras/Images 的可见性或 topic 设置，因此默认未勾选 CameraInfo 图层也能使用相机视角。帧名统一经 Renderer 的 frame-id 规范化路径处理。

在现有 Cameras 的两个 schema subscription 上为 3D 显式设置 `shouldSubscribe: () => true`。仅声明 schema handler 会被面板的图层可见性过滤，并不能建立后台标定订阅。

备选方案是读取 Cameras renderable 私有状态；它受图层可见性和生命周期约束，耦合高。备选方案是按 `camera` 字符串匹配；会误报且无法获得内参，违背数据驱动约束。

### 传感器姿态在 render frame 中直接构造，投影由标定派生并带保守兜底

由于 render frame 已等于 `followTf`，姿态无需再应用该帧的外参。CameraInfo 帧的视点放在局部原点，以项目相机帧约定的正前方观察；无 CameraInfo 的 TF 子帧视点放在局部 Z 轴上方，朝原点中心俯视，并以局部 Y 轴作为屏幕上方。该姿态只在进入传感器视角、更换传感器帧或标定从缺失变为可用时初始化；OrbitControls 在 `camera-frame` 模式下保持启用，后续渲染帧不得覆盖用户主动的旋转、缩放或平移。

从 `fy` 和图像高度推导 vertical FOV；若可从 `fx` 和宽度推导的 horizontal FOV 更窄，则选择不会超出有效图像矩形的投影组合。对于鱼眼，3D 第一人称采用有限的透视近似而不尝试重现超过 180° 的球面投影；这是与 ImageMode 相同数据源但不同产品语义。内参、尺寸或计算结果非法时使用固定安全 FOV 与近远裁剪默认值。

### 过渡与状态变化只在边界事件重置

进入 `camera-frame`、更换传感器帧、或 CameraInfo 从不可用变为可用时，重设传感器帧相机；初始化完成后的连续渲染帧与 TF/CameraInfo 消息不得覆盖用户主动的 OrbitControls 调整。无效 TF、模式退出和 renderer dispose 都清除临时状态。配置的结构化默认/迁移确保不同面板、共享相机同步不会把 orbit 与传感器视角混合。

## Risks / Trade-offs

- [ROS optical frame 与车体轴约定不同] → CameraInfo 对应光学坐标系，统一使用 `+Z` 前向、`-Y` 向上、`+X` 向右；实际 front_wide_camera 外参也验证了此约定。不得再把车体 `+X` 前向用于相机光学帧。
- [OrbitControls / ViewHelper 在构造时缓存 up 轴] → 仅在相机 up 轴变化时释放并重建控制器和方向辅助器，保留原有鼠标/键盘配置；同类相机换帧不需要重建，退出时恢复 Z-up。
- [鱼眼真实视场超过透视相机能力] → 第一人称只保证中心前向的 3D 观察；完整鱼眼图像继续由 ImageMode 呈现，并在长期文档写明限制。
- [CameraInfo 晚于 TF 到达] → 先以传感器帧中心俯视，标定到达后切换到精确前向投影；不得闪烁报错或退回旧的远景姿态。
- [自动建议打断用户] → 默认持久化为 orbit，自动切换只发生在当次由根帧进入传感器子帧且尚无显式用户选择时；UI 始终显示当前模式并允许立即切回。

## Migration Plan

1. 为新配置字段添加默认值与兼容读取：缺失值一律解析为 `orbit`。
2. 实现数据索引和相机控制器分支，添加单元测试以及布局序列化/面板测试。
3. 在含 `/sensorparam` 的 MCAP 上验证 front/side/rear 相机帧、非相机帧和标定延迟路径；仅在用户明确要求时使用 CDP 做浏览器验收。
4. 若发生回归，移除/禁用 `camera-frame` 模式即可恢复到旧轨道行为；不会破坏已有布局字段。
