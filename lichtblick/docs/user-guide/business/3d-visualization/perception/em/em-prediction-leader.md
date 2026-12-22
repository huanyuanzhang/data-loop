---
title: EM 领航车预测
sidebar_topic: /perception/em/predictionleadervehicle
order: 60
feature_id: lead-vehicle-layer
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/LeadVehicleEmFilter.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
last_updated: 2026-09-20
---

# EM 领航车预测

保持 `ego_model`，只打开 `/perception/em/predictionleadervehicle`。topic 展开后检查领航车模型、挂车、挂角、标签和预测轨迹子项；图例分类及 topic 小三角必须展开后再截图核对。

![领航车 topic 子项与 3D 预测轨迹](../../../../images/3d-em-prediction-leader.png)

## 数据组成与渲染规则

领航车消息直接决定 `lead_vehicle`、`trailer`、`label` 和 `prediction_trajectory` 的模型与轨迹。截图中的蓝色车辆和蓝色线分别对应领航车与预测轨迹；`目标过滤` 控制是否保留目标。主/从板由当前板卡 topic 决定。

## 看不到时排查

### 领航车几何的真实计算

输入为 `prediction_obstacle[].perception_obstacle`：`position`、`theta`、`length`、`width`、`height`、`id`、类型和 `trajectory[]`。converter 先按外层 `id` 排序，再为每项分配稳定 marker slot。

- 牵引车固定为 `7.975 × 2.55 × 3.95m`；后轴中心由整车 `length` 和车头/车尾固定偏移计算。
- 当 `perception_obstacle.length > 7.975m` 时才计算挂车；挂车长度为整车长度扣除前后固定偏移和 `0.3m` 铰接余量，结果不大于 `0.1m` 时不画挂车。
- `tralier_valid=true` 且 `tralier_angle` 有限时使用挂角，否则挂车仍可显示但角度回退为 0。`tralier` 拼写按现有协议字段保留。
- 预测轨迹从概率最高的轨迹取点，点数大于 1 才输出 `prediction_trajectory`，按点速度使用蓝→红渐变，保留领航车原有的线宽 `0.85`、alpha `1`。

`lead_vehicle`、`trailer`、`prediction_trajectory`、`label` 是独立 namespace；位置、航向、尺寸任一关键字段非有限时跳过该项目，不在原点生成模型。

检查当前帧是否有领航车、主/从板 topic 是否匹配、挂车长度和 `tralier_valid` 是否有效，并检查坐标系 TF。
