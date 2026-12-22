## Why

3D 面板当前将“坐标系”仅实现为场景重投影的参考系；选择 `front_short_camera` 或环状 LiDAR/Radar 帧后，轨道相机仍保留原有的距离和俯视角。功能链路虽正确，但它不符合用户希望观察相应传感器原点与姿态的直接预期，且在静态、内容稀疏的数据中几乎无法感知切换结果。

需要把“切换到传感器帧”明确扩展为可见的传感器视角切换，同时保留根帧和现有手动轨道浏览的兼容行为。

## What Changes

- 在 3D 面板增加“传感器视角”跟随模式：选择 TF 树中的传感器子帧时，视点定位在该帧局部原点并继承其姿态；有 CameraInfo 的相机沿前向观察，环状 LiDAR/Radar 在原点上方中心俯视。该姿态只作为切换时的初始值，用户仍可用现有 OrbitControls 自由浏览。
- 将传感器视角作为显式、可持久化的视图模式；用户可切回现有的轨道跟随模式，根帧和普通无父节点 TF 不被强制解释为光学相机。
- 选择缺少可用 TF 的帧时继续显示 `frameNotFound`，并且不进入传感器视角模式。
- 补充传感器视角切换、手动退出/复位、根帧兼容性的单元测试和长期功能文档。

## Capabilities

### New Capabilities

- `three-dee-camera-frame-view`: 3D 面板可将已选择且存在的传感器坐标系作为第一人称或中心俯视观察视角，并可显式返回轨道浏览模式。

### Modified Capabilities

- 无。

## Impact

- 影响 `packages/suite-base/src/panels/ThreeDeeRender` 的渲染配置、`CameraStateSettings`、相机控制器、设置树与配置迁移/默认值。
- 影响 3D 面板的中英文设置文案及其测试；不修改 `/sensorparam`、TF 转换器、点云坐标转换或相机图像投影模型。
- 相机帧识别须复用已进入渲染器的相机标定/图像信息，不以字符串前缀猜测；无 CameraInfo 的传感器子帧采用中心俯视，根帧/无父节点 TF 保持既有轨道跟随语义。

## Documentation Target

- 新增长期文档 `docs/features/three-dee-camera-frame-view/`（README、design、impl），记录“显示参考系”与“第一人称相机视角”的差异、相机帧判定、状态持久化与验证场景，并在 `docs/INDEX.md` 登记。
- 在 `docs/features/sensorparams-calibration/` 保留其对 CameraInfo/TF 数据供给的交叉链接；不复制本功能的产品语义。
- 验收标准：选择一个有 TF 和 CameraInfo 关联的相机帧后呈现该帧前向视角；选择环状传感器帧后呈现中心俯视；根帧仍按既有轨道行为；无效帧保持错误可见。
