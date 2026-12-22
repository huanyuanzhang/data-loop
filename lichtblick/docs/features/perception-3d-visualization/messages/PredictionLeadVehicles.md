# PredictionLeadVehicles

> 来源: `perception_em_msgs.msg.PredictionLeadVehicles`
> Proto: `proto/interface_msgs/perception_em_msgs/proto/PredictionLeadVehicles.proto`, `PredictionLeadVehicle.proto`

## Proto 字段完整定义

```
PredictionLeadVehicles
├── header, common_header
├── global_localize_state, local_localize_state
├── prediction_lead_vehicle: PredictionLeadVehicle[]
│   ├── id: fixed32                            # 领航车 ID
│   ├── global_localize_state: LocalizeState   # 全局定位
│   ├── local_localize_state: LocalizeState
│   ├── control_command: Control               # 控制指令
│   │   └── (throttle, brake, steer...)
│   ├── chassis_info: ChassisInfo              # 底盘信息
│   │   └── (speed, gear, wheel_speed...)
│   ├── veh_body_info: VehicleBodyInfo         # 车身信息
│   ├── prediction_obstacle: PredictionObstacle # 预测障碍物
│   │   ├── perception_obstacle: EmObstacle    # 障碍物
│   │   ├── prediction_trajectory[]            # 预测轨迹
│   │   ├── is_static, is_caution
│   └── pred_v2v_hmi_veh_conf: HmiVehicleConfig
├── pred_hmi_veh_conf: HmiVehicleConfig
└── error_code
```

## 展示策略

> V2V 物体专用金色，参考 [../README.md](../README.md) 公共样式约定中的 V2V 物体颜色

继承 PredictionObstacle 全部展示，额外叠加 V2V 标记：

### 几何层

| 元素         | 渲染方式                | 颜色           | 透明度层次 |
| ------------ | ----------------------- | -------------- | ---------- |
| **3D bbox**  | cube                    | 金色 (1,0.8,0) | 0.7 强调层 |
| **预测轨迹** | 最高概率单条 line strip | 蓝→红速度渐变  | 1.0        |

### Label 层（当前实现）

```
LEAD#5
23.4m 12.5m/s CAR
```

- 第一行前缀固定为 `LEAD#`
- 第二行显示 `距离 + 速度 + sub_type`
- 当前不附加第三行来源/track 文本
- Label 颜色为金色，和 bbox / focus footprint 保持一致

### 设计决策表

| 决策项          | 选择                                                       | 理由                                           |
| --------------- | ---------------------------------------------------------- | ---------------------------------------------- |
| V2V bbox 颜色   | 金色 (1,0.8,0,0.7)                                         | 区分本车感知（白/绿）与 V2X 接收（金）         |
| V2V 轨迹颜色    | 复用 planning `traj` 蓝→红速度渐变，透明度 1，线宽 0.85     | 保留领航车原有的轨迹可见性和视觉层级             |
| V2V 轨迹选择    | 仅最高概率一条                                             | 避免多条候选线干扰规划对比                     |
| ID 前缀         | LEAD#                                                      | 强调这是领航车对象，而不是普通 V2X 障碍物      |
| 无底盘/控制详情 | 仅摘要                                                     | chassis_info/control_command 信息量大，待增强  |

### 已实现

- [x] V2V 金色 3D 包围盒
- [x] 预测轨迹渲染（单条同宽轨迹，颜色按速度渐变）
- [x] LEAD# ID 前缀 Label

### 待增强

- [ ] chassis_info 底盘信息详情 (speed, gear 等)
- [ ] control_command 控制指令摘要
- [ ] pred_v2v_hmi_veh_conf HMI 配置展示

## 代码位置

`packages/suite-base/src/messageConverters/obstacleConverters.ts` → `predictionLeadVehiclesConverter`
