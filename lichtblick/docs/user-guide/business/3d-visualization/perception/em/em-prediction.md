---
title: EM 预测
sidebar_topic: /perception/em/prediction
order: 40
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/markerHelpers.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TopicMarkers.ts
last_updated: 2026-09-20
---

# EM 预测（`/perception/em/prediction`）

保持 `ego_model`，单独打开 `/perception/em/prediction`。这个 topic 的每个元素同时包含“当前预测障碍物框”和“未来预测轨迹”，两者由同一个 `prediction_obstacle[]` 元素生成。

![EM prediction 的 Topic、预测框、预测轨迹和展开图例](../../../../images/3d-em-prediction.png)

## 功能是什么

`predictionObstaclesConverter` 将 `perception_em_msgs.msg.PredictionObstacles` 转成 `visualization_msgs.msg.MarkerArray`。它不读取 `/perception/em/obstacles` 来补框，也不把多个概率轨迹全部画出来，而是对当前预测消息逐项生成目标框、朝向箭头、标签，以及每个目标概率最高的一条未来轨迹。

## 入口与按钮位置

3D 面板 → Settings → Topics，展开 `/perception/em/prediction`。该 topic 下的图层可以独立控制：

| 设置项                  | 作用                                                                    |
| ----------------------- | ----------------------------------------------------------------------- |
| `目标过滤`              | 控制 `showDebugObstacles`；开启后只保留 `is_debug_obstacle == 1` 的目标 |
| `box`                   | 预测障碍物的半透明包围盒                                                |
| `edge`                  | 包围盒边线                                                              |
| `heading`               | 根据 `theta` 绘制的白色朝向箭头                                         |
| `label`                 | ID、来源、距离、速度、类型、尺寸、航向角和跟踪时长                      |
| `prediction_trajectory` | 概率最高的未来轨迹，按轨迹点速度着色                                    |

图例展开后，`Prediction` 代表当前 topic 的目标框和标签；“预测目标”中动态目标为绿色、静态目标为灰色；“预测轨迹”是 0–28 m/s 的红→黄→绿→青→蓝速度色带。

## 按代码展开的渲染逻辑

### 1. 消息和目标入口

converter 读取顶层 `header`、`prediction_obstacle[]`，并通过 `resolveMessageTaxonomy(m)` 解析类型版本。每个数组元素读取：

```text
prediction_obstacle[i]
├── perception_obstacle
│   ├── id
│   ├── position.{x,y,z}
│   ├── velocity.{x,y,z}
│   ├── theta
│   ├── length / width / height
│   ├── sub_type
│   ├── message_source
│   ├── tracking_time
│   └── is_debug_obstacle
├── is_static
├── is_caution
└── prediction_trajectory[]
```

当前实现使用 `perception_obstacle` 的位置、尺寸和航向作为框的几何来源；`prediction_obstacle.is_static` 只决定静态/动态颜色，`is_caution` 在该 converter 中没有参与显示判断。

### 2. debug 目标过滤

每个目标在生成任何 marker 之前执行：

```ts
shouldShowDebugObstacle(event, perceptionObs.is_debug_obstacle);
```

实际规则是：

| `topicConfig.showDebugObstacles` | `is_debug_obstacle`  | 结果   |
| -------------------------------- | -------------------- | ------ |
| `false` 或未配置                 | 任意值               | 显示   |
| `true`                           | `1`                  | 显示   |
| `true`                           | 非 `1`               | 不显示 |
| 任意                             | `undefined` / `null` | 显示   |

因此截图中的“目标过滤 Off”按当前代码表示不过滤 `is_debug_obstacle`。如果打开过滤开关，目标框、标签和预测轨迹会一起被跳过；不会只隐藏轨迹。

### 3. 当前预测障碍物的 box、edge、heading

通过以下字段生成几何：

| 字段                  | 输出 namespace                    | 代码行为                           |
| --------------------- | --------------------------------- | ---------------------------------- |
| `position.x/y/z`      | `box`、`edge`、`heading`、`label` | 作为目标中心；缺失时分别回退为 `0` |
| `length/width/height` | `box`、`edge`、`label`            | 作为尺寸；缺失时回退为 `1`         |
| `theta`               | `box`、`edge`、`heading`、`label` | 作为包围盒旋转角和标签中的航向角   |
| `is_static`           | `box`、`edge`                     | 静态使用灰色，非静态使用绿色       |

动态目标使用 `PREDICTION_BOX_COLOR = (0, 1, 0, 1)`，静态目标使用 `(0.5, 0.5, 0.5, 1)`；填充透明度为 `0.7`，边线使用不透明的同色。`heading` 从目标前方绘制白色箭头，起点由 `length` 和 `theta` 决定，最小箭头长度为 `1.4`。

### 4. label 的来源和格式

标签由 `pushDreamviewLabel()` 合并成多行文本：

```text
第一行：#{perception_obstacle.id} {message_source}
第二行：{平面距离} {速度}m/s {sub_type 类型名}
第三行：{theta} {长×宽×高}
第四行：{STATIC|MOVING} track {tracking_time}s
```

具体规则：

- `id` 缺失时使用 `prediction_obstacle[]` 的数组下标 `idx`。
- 速度是 `sqrt(velocity.x² + velocity.y² + velocity.z²)`，标签保留一位小数。
- 距离是 `sqrt(position.x² + position.y²)`，不包含 z 轴。
- 类型由 `sub_type` 经过当前 taxonomy 解码；不是直接把数字打印出来。
- `message_source` 经过 `getEmObstacleMessageSourceName()` 转成来源文字。
- `tracking_time` 缺失时为 `0`，`is_static=true` 显示 `STATIC`，否则显示 `MOVING`。

### 5. 未来预测轨迹

每个 `prediction_obstacle` 的 `prediction_trajectory[]` 先由 `sortTrajectoriesByProbability()` 按 `probability` 从高到低排序，只取第一个元素：

```text
primaryTrajectory = sortTrajectoriesByProbability(prediction_trajectory)[0]
```

然后读取 `primaryTrajectory.trajectory[]` 中每个点的：

| 输入                             | 处理           | 结果                                 |
| -------------------------------- | -------------- | ------------------------------------ |
| `trajectory[i].path_point.x/y/z` | 组成三维轨迹点 | z 额外加 `1`，避免与地面/框重合      |
| `trajectory[i].v`                | 读取轨迹点速度 | 用于该点的颜色映射                   |
| `trajectory[]` 点数 ≤ 1          | 不生成线       | 目标仍保留 box、edge、heading、label |

轨迹输出为 `prediction_trajectory / LINE_STRIP`，线宽 `0.6`，alpha=`0.6`，与规划轨迹使用相同的速度色带；这项样式只作用于预测障碍物，不改变自车规划轨迹或领航车轨迹。`speedToTrajectoryColor()` 将速度限制在 `0–28 m/s`：低速端为红色，高速端为蓝色；轨迹点没有 `v` 时，回退使用当前障碍物速度。

### 6. 时间、坐标系和清理

- marker header 使用预测消息的有效时间 `getEffectiveEventTime(event)`。
- frame 使用顶层 `header`，并通过 `normalizeVehicleFrameId()` 归一化后参与 TF 查找。
- 每条消息都先输出一个 `DELETEALL`，再输出当前消息生成的 marker；因此目标从数组中消失后，旧框和旧轨迹不会残留。
- `prediction_trajectory` 的 marker ID 使用本条消息内独立递增的 `predId`，而 box/edge/heading/label 使用障碍物数组下标 `idx`。

## 为什么看不到

| 现象                 | 优先检查                                                                                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 整个目标都没有       | `/perception/em/prediction` 是否有消息；`showDebugObstacles` 是否开启且目标的 `is_debug_obstacle` 不是 `1`；topic 是否被隐藏                              |
| 有框但没有轨迹       | `prediction_trajectory[]` 是否为空；最高概率轨迹的 `trajectory[]` 是否只有 0 或 1 个点；`path_point` 是否有有效数据；`prediction_trajectory` 子项是否隐藏 |
| 只有标签没有正确位置 | `position`、尺寸、消息时间和 `header.frame_id`；检查当前显示坐标系到消息 frame 的 TF                                                                      |
| 轨迹高度看起来偏高   | 代码会对每个预测点执行 `z + 1`，这是当前实现的防重合偏移                                                                                                  |
| 颜色与预期不同       | `is_static` 为真时框和边线会变灰；轨迹颜色由每个点的 `v` 决定，不跟随框颜色                                                                               |

## 技术备注

这一路径是完整快照渲染，不保存上一条消息的预测目标状态。显示结果只由当前 `PredictionObstacles` 消息和当前 topic 配置决定；当前障碍物框与未来轨迹也没有跨 topic 关联。
