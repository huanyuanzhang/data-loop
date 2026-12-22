## 1. 配置与传感器帧信息

- [x] 1.1 为 3D RendererConfig、默认配置和布局兼容读取加入 `orbit | camera-frame` 视图模式；缺失字段解析为 orbit，并用定向 TypeScript/面板配置测试验证历史布局不改变行为。
- [x] 1.2 增加仅在 3D 模式运行的 CameraInfo 索引，按规范化后的 `header.frame_id` 保存最新有效标定且不依赖图层可见性；用单元测试验证 `/sensorparam` 转换后的 CameraInfo、重复消息和无效标定处理。
- [x] 1.3 在选择坐标系的边界处理“相机帧前向、环状传感器中心俯视、显式 orbit 选择优先”；用 CameraStateSettings 测试验证这些状态迁移。

## 2. 第一人称相机控制

- [x] 2.1 在 CameraStateSettings 中实现 `camera-frame` 传感器帧姿态：相机帧在 render frame 原点前向观察，环状传感器在原点上方俯视；只在切换边界初始化姿态，后续保持 OrbitControls 可用且不覆盖用户操作。
- [x] 2.2 从 CameraInfo 内参/尺寸计算透视投影参数并实现非法或缺失标定的安全 FOV、near/far 兜底；用定向测试验证针孔、鱼眼近似和零/NaN 参数不会造成渲染错误。
- [x] 2.3 在设置树新增中英文“视图模式”控件和帮助文本，明确它区别于“坐标系/显示参考系”；验证设置操作、Reset、共享相机状态不会把第一人称和轨道状态混合。

## 3. 兼容性与验收

- [x] 3.1 补充 Renderer/ThreeDeeRender 集成测试：传感器帧选择时的参考系重投影和相机姿态、根帧保持轨道模式、无效帧显示 frameNotFound 且不进入传感器视角；运行对应定向测试或轻量 tsc --noEmit 验证。
- [x] 3.2 在带 `/sensorparam` 的回放数据上做手工验收：front/side/rear 相机前向视图、LiDAR/Radar 中心俯视均可见且 point cloud/markers 不被裁剪；只有在用户明确要求时再以 CDP 截图与 console 检查验收。已在 `all.mcap` 上切换 `front_short_camera`、`front_long_lidar`、`vehicle` 并确认画面变化与无新增 console error。

## 4. 文档同步

- [x] 4.1 新增 `docs/features/three-dee-camera-frame-view/{README,design,impl}.md`，登记 source_paths、设计决策、坐标系与视图模式的边界、相机帧判定、鱼眼限制和验收结果；在 `docs/INDEX.md` 增加入口，并在 sensorparams-calibration 文档建立交叉链接；运行 `bash scripts/check-feature-docs.sh three-dee-camera-frame-view` 验证通过。

## 5. 光学轴回归修复

- [x] 5.1 修正 CameraInfo 帧为 +Z 前向、-Y 向上；补齐隐藏标定图层的 shouldSubscribe；同步 OrbitControls 和 ViewHelper 的 up 轴缓存，保留自由操作。真实 CameraStateSettings/OrbitControls smoke、实际 front_wide_camera 外参数学检查，以及 CDP 隐藏图层索引/相机原点/上方向/旋转交互/与 lidar 往返截图和 console 检查均已通过。
