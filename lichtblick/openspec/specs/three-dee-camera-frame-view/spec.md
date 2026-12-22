# three-dee-camera-frame-view Specification

## Purpose
使 3D 面板在用户选择传感器坐标系时能提供与该帧原点和姿态一致的可感知观察视图：相机帧前向观察，环状传感器中心俯视，而不是只在远距离轨道视角中悄然重投影场景；同时保持根帧和布局兼容性。

## Requirements

### Requirement: 选择传感器坐标系进入传感器视角

当用户把 3D 面板的显示坐标系切换为 TF 树中的传感器子帧时，面板 SHALL 将观察相机切换到该帧局部坐标：CameraInfo 帧沿传感器正前方观察，无 CameraInfo 的环状传感器在原点上方中心俯视。该视图 MUST 不继承先前轨道视图的远距离、俯仰角或方位角；完成初始定位后 MUST 保持 OrbitControls 可用，且不得在后续渲染帧覆盖用户的交互姿态。

#### Scenario: 从 vehicle 切换到前视相机帧

- **WHEN** 用户从 `vehicle` 选择存在且已标定的 `front_short_camera`
- **THEN** 场景继续以 `front_short_camera` 为显示参考系重投影
- **AND** 观察相机位于该帧原点并沿该帧正前方观察，而非保留 vehicle 的远距离俯视轨道姿态
- **AND** 用户随后仍可旋转、缩放或平移该视图

#### Scenario: 从 vehicle 切换到环状传感器帧

- **WHEN** 用户从 `vehicle` 选择存在父帧的 LiDAR 或 Radar 坐标系
- **THEN** 场景继续以该传感器帧为显示参考系重投影
- **AND** 观察相机位于该帧原点上方并中心俯视，屏幕方向与该帧局部轴一致

#### Scenario: 相机光学坐标系不被误当作车体坐标系

- **WHEN** 用户选择具有 CameraInfo 的 `front_wide_camera`
- **THEN** 观察方向 MUST 是该光学帧的 `+Z`，屏幕上方 MUST 是 `-Y`，屏幕右方 MUST 是 `+X`
- **AND** OrbitControls 更新和后续自由操作不得因沿用旧的 up 轴缓存而使画面翻转

#### Scenario: 相机帧在标定稍后到达

- **WHEN** 用户先选择一个已存在的相机 TF 帧，随后该帧的 CameraInfo 到达
- **THEN** 面板先显示该传感器帧的中心俯视视图，CameraInfo 到达后自动切换为该帧的第一人称视角

### Requirement: 第一人称视角使用相机标定确定投影范围

第一人称视角 SHALL 在关联 CameraInfo 有效时使用其内参和图像尺寸推导透视视场；在没有有效内参但相机帧已被识别时，面板 MUST 使用安全的透视兜底视场。渲染 MUST 保留有效的 near/far 裁剪范围，避免近处点云或障碍物被默认远景相机状态裁掉。

#### Scenario: 有效标定控制视场

- **WHEN** 选中的相机帧具备有效的 CameraInfo 内参和图像尺寸
- **THEN** 第一人称相机的投影视场与该标定一致
- **AND** 该视图使用透视投影

#### Scenario: 已识别帧的标定字段不可用时安全降级

- **WHEN** 相机帧已经通过其 `CameraInfo.header.frame_id` 被识别，但当前 CameraInfo 尺寸为零或内参不可用
- **THEN** 面板仍显示一个前向透视视图
- **AND** 不抛出配置或渲染错误

### Requirement: 用户可以返回轨道浏览

3D 面板 SHALL 提供可发现的视图模式设置，使用户能从第一人称相机视角返回现有的轨道浏览模式。轨道模式 MUST 保持 `followTf` 和 `followMode` 的既有语义，且其历史布局在未显式启用第一人称时不得被迁移为第一人称视图。

#### Scenario: 用户退出相机视角

- **WHEN** 用户将视图模式切回轨道浏览
- **THEN** 面板恢复当前显示坐标系下的可交互轨道相机
- **AND** 用户可继续使用既有的距离、俯仰、方位和复位控制

#### Scenario: 恢复历史布局

- **WHEN** 面板加载不包含新视图模式字段的既有布局
- **THEN** 面板 MUST 保持既有轨道浏览行为
- **AND** 不会因 `followTf` 恰好是相机帧而自动改变保存的历史布局

### Requirement: 根帧和无效帧保持明确行为

根帧或没有父节点的普通 TF 帧 SHALL 保持原有的显示参考系与轨道跟随行为，不得按命名猜测为传感器。所选坐标系不在 TF 树时，面板 MUST 保留 `frameNotFound` 错误提示，并且不得进入传感器视角。

#### Scenario: 选择无父节点的普通 TF 帧

- **WHEN** 用户选择一个在 TF 树中存在但没有父节点、且没有关联 CameraInfo 的帧
- **THEN** 面板按既有轨道跟随规则显示该参考系
- **AND** 不会把该帧误当作传感器视角

#### Scenario: 选择不存在的帧

- **WHEN** 用户选择不在 TF 树中的坐标系
- **THEN** 设置中显示 `frameNotFound` 错误
- **AND** 面板不激活第一人称相机视角
