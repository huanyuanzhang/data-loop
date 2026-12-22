# PredictionObstacles

> 来源: `perception_em_msgs.msg.PredictionObstacles`
> Proto: `proto/interface_msgs/perception_em_msgs/proto/PredictionObstacle.proto`, `PredictionTrajectory.proto`

## Proto 字段完整定义

```
PredictionObstacles
├── header, common_header
├── global_localize_state, local_localize_state
├── prediction_obstacle: PredictionObstacle[]
│   ├── perception_obstacle: EmObstacle  # 继承 EmObstacle 全部字段
│   ├── prediction_trajectory: PredictionTrajectory[]
│   │   ├── maneuver_type: uint32        # PredictionTrajectoryType 枚举
│   │   ├── probability: double          # 轨迹概率 (0~1)
│   │   ├── trajectory: TrajectoryPoint[]
│   │   │   └── path_point: PathPoint { x, y, z, theta, kappa, ... }
│   │   │   └── v, a, da, relative_time
│   │   └── approximate_length: float
│   ├── is_static: bool
│   └── is_caution: bool
└── error_code
```

## 枚举对照

### PredictionTrajectoryType (maneuver_type)

| 值  | 名称         | 中文   |
| --- | ------------ | ------ |
| 0   | UNKNOWN      | 未知   |
| 1   | STATIONARY   | 静止   |
| 2   | MOVING       | 移动   |
| 3   | LEFT_CHANGE  | 左变道 |
| 4   | STRAIGHT     | 直行   |
| 5   | RIGHT_CHANGE | 右变道 |

## 展示策略

> 展示结构对齐 RViz `/debug_tool/prediction/viz/traj`；预测框使用 topic 级绿色，静态状态使用灰色，预测轨迹按速度渐变，参考 [../visualconfig/perception-prediction-visualization.md](../visualconfig/perception-prediction-visualization.md)

`/pnc/safety/virtual_scene/prediction` 使用相同的 `PredictionObstacles` 数据结构和几何/标签规则；其
`box`、`edge` 不区分 `is_static`，统一使用醒目黄色（`1, 0.84, 0, 1`），以便危险场景测试时快速识别。
`heading`、`label` 和 `prediction_trajectory` 的显示方式保持一致，其中预测轨迹仍按点速度渐变。

继承 EmObstacle 全部展示，额外叠加预测信息：

### 几何层 (增量)

| 元素                 | 字段                                          | 渲染方式                                      | 颜色               | 透明度层次 | 优先级 |
| -------------------- | --------------------------------------------- | --------------------------------------------- | ------------------ | ---------- | ------ |
| **3D bbox**          | perception_obstacle                           | cube, z+=h/2，默认关闭 `box`/`edge` namespace | 动态绿色 (0,1,0)   | 0.7 强调层 | P0     |
| **状态覆盖-静态**    | is_static=true                                | cube                                          | 灰色 (0.5,0.5,0.5) | 0.7 强调层 | P0     |
| **预测轨迹（当前）** | 最高概率 `prediction_trajectory[].trajectory` | line strip (thickness 0.6)                    | 蓝→红速度渐变      | 0.6 线条层 | P1     |

当前先不做 maneuver 分色，也不同时展开多条候选轨迹；仅渲染最高概率那一条。障碍物预测轨迹
使用 `0.6` 宽、`0.6` alpha，颜色直接复用 planning `traj` 的速度映射：低速偏蓝，高速偏红，
按每个 `trajectory[i].v` 逐点渐变；这项样式不改变自车规划轨迹或领航车预测轨迹。

### Label 层（复用 EmObstacles 三行 + 预测增量）

| 字段      | 内容                | 位置   |
| --------- | ------------------- | ------ |
| is_static | `STATIC` / `MOVING` | 第四行 |

```
#123 FUSION
23.4m 12.5m/s CAR
0.18 4.8x2.0x1.7
STATIC track 3.2s
```

- 前三行与 EmObstacles 保持一致：ID/来源、距离/速度/子类型、theta/尺寸
- 第四行固定显示 `STATIC` / `MOVING` 与 `tracking_time`
- 来源统一在第一行显示为 `HOST` / `V2X` / `FUSION`
- `is_caution` 保留在协议字段中，但当前可视化不参与着色、外框或标签，和 RViz 行为一致。

### 设计决策表

| 决策项           | 选择                                 | 理由                                                        |
| ---------------- | ------------------------------------ | ----------------------------------------------------------- |
| bbox 默认显隐    | 默认关闭 `box`/`edge` namespace      | 减少预测层对主视图的遮挡，轨迹和标签仍可独立显示            |
| bbox 默认颜色    | topic 级绿色 (0,1,0,0.7)             | 对齐 RViz prediction 的 object_model                        |
| safety bbox 颜色 | topic 级醒目黄色 (1,0.84,0,0.7)      | `/pnc/safety/virtual_scene/prediction` 用于危险场景测试识别 |
| 预测轨迹当前颜色 | 复用 planning `traj` 的蓝→红速度渐变 | 与规划主轨迹认知一致，速度变化一眼可见                      |
| 静态物体颜色     | 灰色 (0.5,0.5,0.5,0.7)               | 保留静态状态提示，同时不使用 type 颜色                      |
| 轨迹选择策略     | 仅最高概率一条                       | 先简化视觉，避免与规划路径对比时干扰                        |
| 轨迹线宽         | 0.6                                  | 障碍物预测轨迹使用独立宽度，保持可见性                      |
| 轨迹透明度       | 0.6                                  | 仅调整障碍物预测线，不改变自车和领航车                      |
| Label 状态标记   | `STATIC/MOVING` 在第四行             | 在复用 EM 基础信息后保留预测目标运动状态                    |

### 待增强

- [ ] 是否恢复多条候选轨迹并增加独立显隐/标注

## 代码位置

`packages/suite-base/src/messageConverters/obstacleConverters.ts` → `predictionObstaclesConverter`
