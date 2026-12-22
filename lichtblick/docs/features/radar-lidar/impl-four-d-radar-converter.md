# 前向 4D 雷达目标可视化

> 技术实现入口见 [README.md](./README.md)。

`/data_interface/sensor/front_4d_radar` 使用
`canbus_sensor_msgs.msg.DeepwayFourDRadarObsArray`。它的 `radar_obs` 是航迹目标，
不同于原始雷达点：由 ThreeDeeRender 的 **`FrontFourDRadar` SceneExtension** 直接订阅
原始消息，生成本地 MarkerArray（icon/label/velocity 三组 namespace），交给顶层 `Markers`
扩展渲染，topic 仍为原始雷达 topic（设置树中按 topic 显隐、图例按 `front_4d_radar`
匹配）。

> 架构：**不再使用消息管线 converter**。converter 是纯消息函数，无法跨 topic 拿到自车
> 速度；扩展可同时订阅雷达消息和 canbus `Vehicle` 消息（自车速度），速度/坐标修正全部
> 内聚在扩展内部（参照 `LeadVehicles` 扩展模式）。

## 有效目标约定

协议给出 0–255 的航迹编号，其中仅 **1–128** 是目标槽位；但仅凭 ID 仍无法判断一个槽位
是否已初始化。真实数据中，范围内的 ID 也可能搭配 `track_status: 0` 或其他协议外状态，
并携带明显异常的坐标、速度和尺寸。

因此扩展只渲染同时满足以下条件的活跃航迹，不创建任何 marker：

- `id` 缺失或不是整数；
- `id <= 0`；
- `id > 128`。
- `track_status` 缺失、不是整数，或不在 **1–4**（检测、临时激活、稳定、单帧）内。

即使一帧内没有有效航迹，扩展仍发布一个 `DELETEALL` marker，保证已消失的目标不会
残留在 3D 场景中；雷达消息超过 500 ms 未更新（seek/暂停）也会清空场景。

## 坐标处理

雷达上报坐标直接按**车辆坐标系**进入渲染，不再在前向方向叠加固定的 6.5 m 偏移：

```
x（纵向，前正）= lon_center / long_pos
y（横向，左正）= lat_center / lat_pos
```

`header.frame_id` 恒为 `vehicle`（`normalizeVehicleFrameId`），坐标直接按车体系语义
使用，不再额外补偿雷达安装位。

## 主从板 topic 路由

扩展使用 canonical topic `/data_interface/sensor/front_4d_radar`，通过
`resolveBoardTopic` 按当前板卡选择实际输入：

| 板卡 | 雷达输入                                      | 自车速度输入                 |
| ---- | --------------------------------------------- | ---------------------------- |
| 主板 | `/data_interface/sensor/front_4d_radar`       | `/localization/output`       |
| 从板 | `/slave/data_interface/sensor/front_4d_radar` | `/slave/localization/output` |

雷达和自车速度都在订阅谓词与 handler 中使用同一板卡解析；切板时清空已缓存的雷达消息和
自车速度，避免跨板关联。主从切换依赖 `boardTopics.ts` 的显式映射，不做通用 `/slave` 前缀推导。

## 绝对速度（相对速度 + 自车速度）

雷达上报的速度是**相对自车**的速度（前提是静止障碍物应判为静止）。扩展订阅
`/localization/output`（`localization_msgs.msg.LocalizeOutput`）消息，取
`local_localize_result.velocity_in_vehicle`（**车体系**自车速度，x 前正、y 左正）缓存：

```
绝对纵向速度 = long_vel + velocity_in_vehicle.x
绝对横向速度 = lat_vel + velocity_in_vehicle.y
绝对速度     = hypot(绝对纵向速度, 绝对横向速度)
```

静止/动态判定与速度箭头均使用**绝对速度**：静止红（绝对速度 ≤ 0.5 m/s）、运动黄。
未订阅到 `/localization/output` 消息时自车速度按 0 处理，退回原来的相对速度行为，
保证不退化。

## 类别矢量图标（按 type 绘制）

每个目标中心绘制一个**俯视图标**：实心多边形用 `TRIANGLE_LIST`（凸多边形
fan 三角剖分），空心图标用 `LINE_STRIP`（闭合轮廓线）。多边形图标绕目标 `yaw` 旋转，
长轴朝向目标运动方向。除车/卡车外的多边形图标为小尺寸（约 1–2m），替代大目标框避免
画面杂乱；行人（type 7）用 `assets/person.png`、摩托车（type 6）用 `assets/motor.png`，
均以 billboard 贴片渲染（屏幕尺寸恒定，不随目标 yaw 旋转），与 planning 决策图标
同款机制。

| 协议 type                     | 图标               | 实现                                                                           |
| ----------------------------- | ------------------ | ------------------------------------------------------------------------------ |
| 1-overridable、2-passable     | **空心圆**         | LINE_STRIP 闭合圆（半径 0.3m），可穿越                                         |
| 3-obstacle                    | **实心菱形**       | TRIANGLE_LIST（0.84m 对角线），不可穿越                                        |
| 4-truck                       | **感知尺寸外框**   | `target_length × target_width` 矩形外框；尺寸无效回退实心货厢 + 驾驶舱固定图标 |
| 5-car                         | **感知尺寸外框**   | `target_length × target_width` 矩形外框；尺寸无效回退实心车身固定图标          |
| 6-motorcycle                  | **PNC 摩托车图标** | `assets/motor.png` `billboard` 贴片，scale 按 CSS 像素、屏幕尺寸恒定           |
| 7-pedestrian                  | **PNC 行人图标**   | `assets/person.png` `billboard` 贴片，scale 按 CSS 像素、屏幕尺寸恒定          |
| 0-multipath、8-other、unknown | **实心圆**         | TRIANGLE_LIST（半径 0.26m）                                                    |

**空心 / 实心 = 可穿越 / 不可穿越**：可穿可越（overridable/passable）目标只画
轮廓（空心），不可穿越目标实心填充。

**car/truck 感知尺寸外框**：`type` 4/5 且 `target_length`、`target_width` 均为有限值且
≥ 0.3m 时，绘制以目标中心为锚点、绕 `yaw` 旋转的真实尺寸矩形——半透明填充（alpha 0.85）
加同尺寸明线边框（线宽 0.07），效果类似感知障碍物 bbox。任一尺寸小于 0.3m（雷达未测到
有效尺寸或为退化值）时回退为上方表格中的固定矢量图标。

## 颜色约定（`colors.ts` 中 `FOUR_D_RADAR_*`）

- **静止目标红色** `{1, 0, 0}`，**运动目标黄色** `{1, 0.9, 0.2}`；按**绝对速度**
  `hypot(long_vel + 自车速度, lat_vel) ≤ 0.5 m/s` 判定静止。**所有图标统一按此变色**。
- 实心填充 alpha 0.85，空心轮廓线宽 0.07。
- 速度箭头保留 `speedToTrajectoryColor` 渐变着色（仅运动目标，按绝对速度取值）。
- 速度箭头起点：car/truck 感知尺寸外框按目标半长把箭头放到**车头/车尾**（由绝对速度
  沿车头方向的分量决定前进/倒退），避免箭头压在目标中间；其余小图标从中心出发。

## 3D 图例

`legendTopicMap.ts` 的 `Front 4D Radar` 图例与当前 marker 语义一致：动静配色（绝对速度
阈值）→ 空心=可穿越 / 实心=不可穿越 → 其余类型形状。方案：

- **可穿越**（overridable/passable）：**空心圆** swatch（`radarPassable`）；**不可穿越**：
  **实心圆** swatch（`radarSolid`）。二者仅空心/实心之差、形状统一为圆，只表达可穿越
  语义，不绑定具体 type 形状
- 具体 type 形状（菱形/矩形外框/PNG 图标/实心圆等）在「其余类型」分组展示
- 其余类型按实际形状展示：障碍物实心菱形（`radarObstacle`）、卡车/车辆感知尺寸外框
  （`radarBox`，半透明填充 + 明线边框）、多径/其他/未知实心圆；行人（`person.png`）
  与摩托车（`motor.png`）为 PNG billboard 图标（`radarPedestrian`/`radarMotorcycle`
  swatch 示意）
- 速度箭头仅对应运动目标；白色标签的格式为 `4D_ID_类型_横向_纵向`

## 目标标签

格式固定为 `4D_<id>_<类型简写>_<横向>_<纵向>`，例如 `4D_3_car_-1.5_10.0`、
`4D_55_truck_-3.0_12.0`（横向 = lat，左正右负；纵向 = lon，前正，均保留 1 位小数）。
类型简写映射：`multipath→mp`、`overridable→ovr`、`passable→pas`、`obstacle→obs`、
`motorcycle→mot`、`pedestrian→ped`、`other→oth`、`truck/car` 保持原名、`unknown→unk`。

- 位置：marker 锚点保持目标中心；`label_screen_right` 让渲染器沿**当前相机的屏幕右方向**
  偏移 32px，并以文本左边缘锚定。因此无论俯视相机怎么旋转、图标 `yaw` 如何变化，标签
  始终位于图标正右方且不会向左覆盖图标；`z = 0.31m` 只比图标（0.3m）高 1cm，
  避免带俯角的相机将高度差投影为屏幕上方偏移。
- 关注点：文本保持**世界字号 0.16m**，仅其锚点偏移使用屏幕像素。这样视觉位置稳定，同时
  字号仍按 3D 场景距离缩放。

## 字段映射

| Marker 语义 | `DeepwayFourDRadarObs` 字段                                                    | 说明                                                                                    |
| ----------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| 目标 ID     | `id`                                                                           | Marker ID；多部件图标以 `id*8` 起始，避免同 namespace 的 ID 冲突                        |
| 航迹状态    | `track_status`                                                                 | 仅 1–4 进入渲染，避免显示未初始化槽位                                                   |
| 中心位置    | `lon_center`、`lat_center`                                                     | 直接按 vehicle 坐标系使用；缺失时回退到 `long_pos`、`lat_pos`                           |
| 朝向        | `yaw`                                                                          | 协议单位为度，转换为弧度用于图标旋转                                                    |
| 相对速度    | `long_vel`、`lat_vel`                                                          | 加自车速度得到绝对速度：速度箭头（仅运动）+ 动静判定（0.5 m/s 阈值）                    |
| 自车速度    | 当前板卡 `/localization/output` 的 `local_localize_result.velocity_in_vehicle` | 主板使用 `/localization/output`，从板使用 `/slave/localization/output`；未拿到按 0 处理 |
| 感知尺寸    | `target_length`、`target_width`                                                | car/truck 渲染为真实尺寸外框；两者均 < 0.3m 或非有限值时回退固定图标                    |
| 目标类型    | `type`                                                                         | 决定图标形状与实心/空心（可穿越判定）与标签类型名                                       |

每个有效航迹使用 `four_d_radar/{icon,velocity,label}` namespace，
以便 3D 面板按元素独立显隐。

## 协议依赖边界

当前已提供 `DeepwayFourDRadarObs.proto`。数组中 `radar_points`、`radar_freespace` 和
`radar_status` 的上游字段定义尚未提供，因此三个嵌套消息仅保留空壳定义来维持 envelope 的
protobuf wire compatibility；扩展不读取它们，也不将它们展示为点云或状态。拿到正式 proto
后必须替换占位定义，再单独决定原始点和自由空间的渲染方式。
