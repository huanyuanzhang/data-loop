# 实现细节：3D 传感器帧视图

> 产品与范围说明见 [README.md](README.md) 与 [design.md](design.md)。

## 关键数据流

`Cameras` 订阅 `sensor_msgs/CameraInfo` 和 CameraCalibration。在 3D 中显式设置 `shouldSubscribe: () => true`，每次归一化消息后调用 `Renderer.updateCameraInfo()`，由 `Renderer.cameraInfoByFrameId` 按规范化 `header.frame_id` 保存最新标定。注意：只注册 schema handler 不等于订阅；省略 shouldSubscribe 会走 ThreeDeeRender 的可见性过滤，导致隐藏图层的标定索引为空。

`CameraStateSettings` 读取索引和 TF 树：

1. 用户更新 `general.followTf` 时，若帧是 TF 子传感器帧，写入 `cameraViewMode: "camera-frame"`；根帧保持 orbit。若用户明确选过环视，则不自动覆盖该选择。
2. 每个渲染帧在 `startFrame()` 检查所选帧是否仍存在于 TF 树且有父节点。进入该视图或更换传感器帧时，将相机组重置为 identity 并写入一次初始姿态；此后保持 `OrbitControls` 启用，不在每一帧重置相机。
3. 有对应 CameraInfo 时，相机在局部原点沿光学 `+Z` 前向观察，`-Y` 向上；没有 CameraInfo 时，相机在局部 `(0, 0, 20)`，沿 -Z 俯视原点，使用局部 +Y 作为屏幕上方。
4. `OrbitControls` 和 `ViewHelper` 在构造时缓存 up 轴。切换 `-Y`/`+Y`/`+Z` 上方向时释放并重建二者；保留键盘、鼠标与触摸配置，同类相机换帧无需重建。退出到 orbit 时恢复 `+Z` 上方向。
5. `ViewHelper` 子视口传给 Three.js `WebGLRenderer.setViewport()` 的坐标单位必须是 CSS px；Three.js 自行应用 device pixel ratio。手动再乘 DPR 会在高 DPI 屏幕将 gizmo 绘制到主 canvas 外，从而只剩透明点击层。

## 相机数学

- 相机帧位置为所选帧原点 `(0, 0, 0)`；环状传感器位置为 `(0, 0, 20)` 并观察原点。
- 相机帧采用 CameraInfo 光学约定：前向 `+Z`，屏幕上方 `-Y`，屏幕右方 `+X`；环状传感器屏幕上方为局部 `+Y`。
- `fy` 有效时使用 `2 * atan2(height, 2 * fy)` 计算垂直 FOV，并限制到 30°–140°；缺少或非法内参时回退 90°。
- 近裁剪面为 0.05 m，远裁剪面至少为 5000 m，避免点云/标记因原有轨道参数而被裁切。

## 兼容性

`RendererConfig.cameraViewMode` 为可选字段；读取时缺失值按 `orbit` 展示，保留旧 layout 的轨道行为，同时让显式持久化的 `orbit` 选择可以覆盖自动切换。未选择传感器帧、TF 帧不存在或当前帧为根帧时，行为等同原先轨道相机；已有 `frameNotFound` 设置错误继续保留。

## 已知限制

- 这是静态传感器帧观察，不包含动态定位 TF。
- CameraInfo FOV 只表达针孔近似；完整鱼眼/MEI 畸变仍属于图像面板投影模型。
- 当前手动模式优先级存在于面板生命周期内，重新加载旧 layout 会按缺省规则重新识别相机帧。

## 验证

- 定向 TypeScript 检查覆盖 `IRenderer`、`Renderer`、`ThreeDeeRender`、`CameraStateSettings`、`Cameras`，无本次改动引入的类型错误。
- `git diff --check` 通过。
- 早期 CDP 验收只确认了画面变化，未证明光学朝向正确。2026-09-03 的 front_wide_camera 回归发现标定订阅缺失及 +X 前向假设错误，现按实际外参校验：光学 +Z 在 vehicle 中约为 `(0.999924, -0.004813, -0.011363)`，光学 -Y 约为 `(0.011392, 0.006059, 0.999917)`。
- 使用真实 CameraStateSettings 源码与项目实际 OrbitControls 的轻量 smoke 检查：光学朝向、上述外参、键盘平移、后续帧/标定更新/resize 保持交互位置、camera/lidar/vehicle 往返与事件监听释放均通过。未运行 Jest。
- CDP 复验：CameraInfo 图层保持隐藏，索引含 9 个相机帧；front_wide_camera 的 position≈`(0,0,0)`、target=`(0,0,1)`、up=`(0,-1,0)`。截图确认地面位于下方；暂停播放后右键拖动能改变相机姿态，切到 front_long_lidar 再返回仍恢复正确光学朝向，console error 列表为空。
