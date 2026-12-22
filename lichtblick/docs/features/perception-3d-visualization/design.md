# 产品思考

> 技术实现见 [README.md]

## 为什么需要 3D 可视化 + Label

当前 3D 视图只渲染几何形状（线框、多边形），user 无法理解：

1. **障碍物是什么** — 方块可能是车、人、锥桶
2. **障碍物 ID** — 多帧跟踪需要同一 target
3. **运动状态** — 静态还是动态、速度多少
4. **置信度** — 检测可信程度
5. **轨迹预测** — 未来走哪儿、概率多大

Label + 几何的组合让视图从"展示"升级为"分析工具"。而在这一步之后，下一层优化不是“加更多字段”，而是像 Dreamview 那样先把人第一眼需要的信息放到前面。

## 各消息展示策略总览

| 消息                      | 核心几何                                                            | 核心 Label                                                    | 特殊处理                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| EmObstacles               | bbox + heading/velocity + polygon + trajectory + measurements       | ID + 距离 + 速度 + 类型                                       | safety topic 的固定数组槽位通过 ID 关联普通 EM 障碍物，额外显示 `AEB-T` 描边文本                                                             |
| EmLanes                   | lane lines + center lines + boundary points                         | ID + type + color                                             | 中心线低透明度实线；紧急车道线单独高亮                                                                                                       |
| PredictionObstacles       | EmObstacle + prediction trajectories                                | ID + 距离 + 速度 + 类型                                       | 最高概率障碍物轨迹使用独立的细线/低透明度样式，颜色按速度渐变                                                                                |
| Safety virtual prediction | 同 PredictionObstacles 的 bbox + heading + label + 最高概率轨迹     | 与 EM 预测相同                                                | 只对精确 `/pnc/safety/virtual_scene/prediction` 将 box/edge 固定为醒目黄色，轨迹继续表达速度渐变                                             |
| nn/Objects                | 3D bbox                                                             | ID + 距离 + score% + 业务类型                                 | 与图像 2D box 联动                                                                                                                           |
| nn/LaneLines              | 3D lane lines + road surface                                        | ID + type + color + position                                  | 场景类型分色                                                                                                                                 |
| SensorFrameMessage        | lidar=bbox, radar=sphere+velocity；fusion_occ=polygon+velocity 箭头 | lidar: 空间/尺寸字段；radar: 速度/ID；fusion_occ: `#track_id` | 同一 topic 下按 frame_id 分源并合并显示；`/perception/nn/fusion_occ` 精确 topic 走专用分支（只读 objects，全量刷新，与 inner 缓存/TTL 隔离） |
| PredictionLeadVehicles    | PredictionObstacle + golden bbox                                    | V2V#ID + 距离 + 速度                                          | V2V 金色标记                                                                                                                                 |
| TrailerDetection          | head/body polygon contours                                          | TRAC/TRAILER + angle                                          | hing angle arc                                                                                                                               |

## Label 渲染通用样式

| 元素        | 样式                 | 理由                       |
| ----------- | -------------------- | -------------------------- |
| 障碍物 ID   | 黄色短标签第一行     | 最高优先级信息             |
| 距离        | 与 ID/速度同层展示   | 驾驶语义里最直接的空间判断 |
| 类型/子类型 | 第二行尾部           | 辅助识别，但不抢第一眼     |
| 速度        | 第二行主信息         | 运动状态核心信息           |
| 置信度      | 百分比格式           | 简洁明了                   |
| 车道线标签  | 小字号，沿车道线方向 | 不遮挡几何                 |
| billboard   | true                 | 始终面向相机               |

## Dreamview 化布局规范

- **主标签两行内解决**：`ID` 和 `距离/速度/类型` 必须一眼读完
- **白色朝向箭头独立表达**：heading 不再挤进长文本
- **次级面板承接补充字段**：来源、跟踪时长、置信度继续保留，但不抢主视觉
- **预测障碍物轨迹复用 planning.traj 速度渐变**：仅障碍物预测轨迹使用 `0.6` / `0.6`，颜色仍按速度从蓝到红映射；自车规划轨迹和领航车预测轨迹保留原有样式
- **安全虚拟预测保持速度语义**：安全场景 topic 的框和边线固定为醒目黄色，白色朝向箭头、黄色标签和轨迹速度渐变保持原有语义，避免测试目标与普通预测混淆且不丢失速度信息
- **重点目标额外做 footprint 高亮**：警示目标、V2X 目标、lead vehicle 不只改颜色，还要给独立 `focus` 高亮层

## Safety AEB 标识

`/perception/em/safety_related_obstacles` 的 AEB 目标由 `em_obstacle` 的零基下标 `1`、`3`、`5` 定义，而非 `platoon_veh_order`。槽位的有效正 ID 再与 `/perception/em/obstacles` 的障碍物 ID 关联，因此 `AEB-T` 使用普通 EM 障碍物的实时位置、尺寸和航向，而不是 safety topic 的几何。

`AebTargets` extension 缓存两个原始 topic，并在同一渲染帧结束时输出独立 `safety_aeb_targets.aeb` Marker 层。标识位于普通障碍物尾部 `position - heading * (length / 2 + 0.4m)`，高度为 `position.z + height + 0.6m`。它使用白底 alpha 0.92 的红色 `AEB-T` 文本与黑色 2px 描边；前景文本携带底板，八个描边副本保持透明。普通 EM 的 `showDebugObstacles` 过滤同时作用于 AEB-T，避免隐藏的 debug 障碍物仍留下警示文字。默认 layout 隐藏原始 safety topic，只显示合成层；图例以独立“安全告警”类别显示 `AEB-T 安全目标`。

该方案的限制是上游必须保持数组顺序稳定；顺序协议变更时，AEB 槽位、测试与本文档必须同步更新。

## 分类协议版本兼容

`ObjectType` 与 `ObjectSubType` 的数字不是跨协议版本稳定的业务语义，因此 3D converter 不直接以
原始数字决定 Label 或语义色。顶层 `common_header.version` 经 semver 区间解析后选择 taxonomy：

- `<2.0.0`：legacy EM 映射；NN `Objects.type` 维持历史 NN/raw-detector 映射；
- `>=2.0.0 <3.0.0`：EM 使用 v2 `ObjectType/ObjectSubType`；FUOD/FU25D/LOD 的 NN `type` 改按 v2 EM `ObjectSubType`；
- 无效、预发布或未登记版本：安全回退 legacy，并提供诊断，不把未知协议当作最新协议。

未来主版本必须登记新的半开区间和映射表；不得以 `>=2.0.0` 无限期套用 v2。NN 的来源颜色继续由 topic
决定，版本只改变其 type Label 的数值语义。`OccObstacles`、`OccPolygons`、`TrailerDetection` 与 NN

## 局限与方向

**当前局限**：

- Label 仍可能被遮挡
- 多目标密集场景下，短标签虽然比旧版清晰，但仍需要后续做分层显隐
- 无交互（click/hover）

**后续方向**：

- Label 显示开关（类型 / 速度 / 轨迹 可单独 toggle）
- hover 展开详情面板
- 颜色根据类型自动调整（车/人/障不同颜色）
