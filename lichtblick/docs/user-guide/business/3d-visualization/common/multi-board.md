---
title: 主从板数据可视化
feature_id: multi-board-visualization
order: 207
source_paths:
  - packages/suite-base/src/AppSetting.ts
  - packages/suite-base/src/components/AppBar/BoardModeToggle.tsx
  - packages/suite-base/src/components/AppBar/index.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/boardTopics.ts
  - packages/suite-base/src/panels/ThreeDeeRender/ThreeDeeRender.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/Renderer.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legacyInfoOverlay.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/AebTargets.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/LeadVehicleEmFilter.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrackHistory.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficLights.ts
  - packages/suite-base/src/components/AppBar/AutonomyVersion.tsx
  - packages/suite-base/src/messageConverters/pncConverters.ts
  - packages/suite-web/public/autodrive-layouts.json
last_updated: 2026-09-15
ai:
  capabilities:
    - topic.list
    - panel.settings.set
    - diagnostics.visibility.explain
---

# 主从板数据可视化

![3D 面板与顶部布局 Tab](../../../images/slave_visual.png)

## 功能是什么

同一辆车可能有主板和从板两套计算单元。两块板可以分别发布定位、感知、规划、控制和诊断数据；从板 topic 通常以 `/slave/` 开头，主板 topic 通常使用未加前缀的名称。

DVIZ 在 AppBar 提供全局的 **主 / 从** 模式切换。它决定当前 3D 面板及相关诊断显示应该消费哪一套板卡输入，从而避免主板和从板的同语义数据同时进入同一个场景。

这个功能只切换“当前查看哪块板”，不代表：

- 自动生成不存在的从板数据；
- 把主板数据复制成从板数据；
- 将所有未前缀 topic 机械地改成 `/slave/...`；
- 让主板和从板同时叠加显示。

## 入口与当前模式

主从切换按钮位于顶部 AppBar 的右侧区域，在消息时间基准按钮之后、网络状态指示器之前：

- **主**：使用主板专属 topic，通常是未前缀的 `/perception/...`、`/pnc/...` 等名称。
- **从**：使用已确认的 `/slave/...` topic；主从共用 topic 继续使用原来的未前缀名称。
- 默认模式为 **主**。
- 当前选择会保存到本地应用设置 `visualization.boardMode`，重新打开应用后仍会恢复上次选择。
- 悬停按钮会显示“切换查看主板或从板数据；缺失的从板 topic 不显示”的提示。

按钮通常会一直显示，只要顶部 AppBar 可见；即使当前数据源没有任何从板 topic，点击 **从** 也不会自动隐藏按钮，场景没有数据是正常结果。

## 车端/本地仿真 Bridge 实时连接中的操作流程

### Bridge 主板

这是最常见的连接方式：Bridge 只暴露 `/perception/...`、`/pnc/...` 等未前缀 topic。

1. 通过 Bridge 连接车辆或车端数据源，主板的ip请自行查阅
   ![bridge1](../../../images/bridge22.png)
2. 保持 AppBar 为 **主**。
   ![alt text](../../../images/master-button-on.png)
3. 在 3D 面板 Settings → Topics 中打开所需主板图层。

### Bridge 从板

将打开的连接的地址改成 172.16.4.20 或者 172.16.1.32 请自行确认从板地址
![bridge1](../../../images/bridge22.png)

然后页面上右上角选择从板

![slave-button](../../../images/slave-button-on.png)

## 录包或云端回放中的操作流程

直接切换 **主/从** 板子就可以切换默认显示的 topic。
![slave-button](../../../images/slave-button-on.png)

## 主板和从板模式的区别

| 模式 | 板卡专属 topic          | 主从共用 topic   | 是否叠加两套数据 |
| ---- | ----------------------- | ---------------- | ---------------- |
| 主   | 使用未前缀的主板 topic  | 使用未前缀名称   | 否               |
| 从   | 使用 `/slave/...` topic | 仍使用未前缀名称 | 否               |

切换模式后，3D Renderer 会清理当前 renderable、缓存和订阅队列，再重新计算 topic/schema 订阅。因此切换瞬间旧板卡图层会消失，等新板卡消息进入当前帧后再显示。

## 如何判断数据源是否支持从板

先不要只看 Topic 名称是否存在，还要确认该 topic 有实际消息：

1. 打开 3D 面板的 **Settings → Topics**。
2. 搜索 `slave` 或 `/slave/`。
3. 确认目标 topic 有 schema，并且在 Raw Messages 中能看到消息持续到达。
4. 点击 AppBar 的 **从**，再观察当前时间点的 3D 场景。

常见数据形态如下：

| 数据源内容                          | 选择   | 结果                                        |
| ----------------------------------- | ------ | ------------------------------------------- |
| 只有未前缀 topic                    | 主     | 可以查看主板数据                            |
| 只有未前缀 topic                    | 从     | 从板专属图层没有数据；共用 topic 仍可能显示 |
| 同时有未前缀和 `/slave/` 成对 topic | 主     | 读取未前缀 topic                            |
| 同时有未前缀和 `/slave/` 成对 topic | 从     | 读取 `/slave/...` topic                     |
| 只有共用的未前缀 topic              | 主或从 | 两种模式都可读取同一套数据                  |

## Topic 路由规则

板卡模式使用显式 topic 路由表，不是简单的字符串替换。当前有三类 topic。

### 1. 从板自有 topic

这些 topic 在从板模式下切换到对应的 `/slave/...` 名称。下面是当前实现中的完整映射；左列是代码和布局使用的规范 topic，右列是从板实际订阅的 topic。

| 规范 topic                                | 主板模式实际 topic                        | 从板模式实际 topic                              |
| ----------------------------------------- | ----------------------------------------- | ----------------------------------------------- |
| `/app_version`                            | `/app_version`                            | `/slave/app_version`                            |
| `/data_interface/chassis/chassis_info`    | `/data_interface/chassis/chassis_info`    | `/slave/data_interface/chassis/chassis_info`    |
| `/data_interface/chassis/vehicle_body`    | `/data_interface/chassis/vehicle_body`    | `/slave/data_interface/chassis/vehicle_body`    |
| `/data_interface/sensor/front_4d_radar`   | `/data_interface/sensor/front_4d_radar`   | `/slave/data_interface/sensor/front_4d_radar`   |
| `/data_interface/sensor/front_radar`      | `/data_interface/sensor/front_radar`      | `/slave/data_interface/sensor/front_radar`      |
| `/data_interface/sensor/gps_data`         | `/data_interface/sensor/gps_data`         | `/slave/data_interface/sensor/gps_data`         |
| `/data_interface/sensor/imu_data`         | `/data_interface/sensor/imu_data`         | `/slave/data_interface/sensor/imu_data`         |
| `/data_interface/sensor/ins_data`         | `/data_interface/sensor/ins_data`         | `/slave/data_interface/sensor/ins_data`         |
| `/data_interface/sensor/leftfront_radar`  | `/data_interface/sensor/leftfront_radar`  | `/slave/data_interface/sensor/leftfront_radar`  |
| `/data_interface/sensor/leftrear_radar`   | `/data_interface/sensor/leftrear_radar`   | `/slave/data_interface/sensor/leftrear_radar`   |
| `/data_interface/sensor/rightfront_radar` | `/data_interface/sensor/rightfront_radar` | `/slave/data_interface/sensor/rightfront_radar` |
| `/data_interface/sensor/rightrear_radar`  | `/data_interface/sensor/rightrear_radar`  | `/slave/data_interface/sensor/rightrear_radar`  |
| `/diagnosis_output`                       | `/diagnosis_output`                       | `/slave/diagnosis_output`                       |
| `/gps_offset_data`                        | `/gps_offset_data`                        | `/slave/gps_offset_data`                        |
| `/imu_data_flag`                          | `/imu_data_flag`                          | `/slave/imu_data_flag`                          |
| `/imu_offset_data`                        | `/imu_offset_data`                        | `/slave/imu_offset_data`                        |
| `/ins_offset_data`                        | `/ins_offset_data`                        | `/slave/ins_offset_data`                        |
| `/localization/output`                    | `/localization/output`                    | `/slave/localization/output`                    |
| `/mcu_data_source/radar`                  | `/mcu_data_source/radar`                  | `/slave/mcu_data_source/radar`                  |
| `/perception/em/inner/obstacles`          | `/perception/em/inner/obstacles`          | `/slave/perception/em/inner/obstacles`          |
| `/perception/em/obstacles`                | `/perception/em/obstacles`                | `/slave/perception/em/obstacles`                |
| `/perception/em/prediction`               | `/perception/em/prediction`               | `/slave/perception/em/prediction`               |
| `/perception/em/predictionleadervehicle`  | `/perception/em/predictionleadervehicle`  | `/slave/perception/em/predictionleadervehicle`  |
| `/perception/em/safety_related_obstacles` | `/perception/em/safety_related_obstacles` | `/slave/perception/em/safety_related_obstacles` |
| `/pnc/control`                            | `/pnc/control`                            | `/slave/pnc/control`                            |
| `/pnc/control_debug`                      | `/pnc/control_debug`                      | `/slave/pnc/control_debug`                      |
| `/pnc/planning`                           | `/pnc/planning`                           | `/slave/pnc/planning`                           |
| `/pnc/ref_lines`                          | `/pnc/ref_lines`                          | `/slave/pnc/ref_lines`                          |
| `/pnc/safety_control`                     | `/pnc/safety_control`                     | `/slave/pnc/safety_control`                     |
| `/pnc/safety_guardian`                    | `/pnc/safety_guardian`                    | `/slave/pnc/safety_guardian`                    |
| `/pnc/safety_monitor`                     | `/pnc/safety_monitor`                     | `/slave/pnc/safety_monitor`                     |
| `/soft/slave_heartbeat`                   | `/soft/slave_heartbeat`                   | `/slave/soft/slave_heartbeat`                   |
| `/soft/slave_heartbeat_output`            | `/soft/slave_heartbeat_output`            | `/slave/soft/slave_heartbeat_output`            |

例如，3D 面板在从板模式下会将规划输入从：

```text
/pnc/planning
```

切换为：

```text
/slave/pnc/planning
```

### 2. 主从共用 topic

确认两块板使用同一个未前缀名称的 topic 不参与板卡切换。当前实现的完整共享清单如下：

| 共享 topic                                           | 说明               |
| ---------------------------------------------------- | ------------------ |
| `/data_interface/sensor/front_long_lidar/pointcloud` | 主从共用传感器点云 |
| `/data_interface/sensor/left_lidar/pointcloud`       | 主从共用传感器点云 |
| `/data_interface/sensor/right_lidar/pointcloud`      | 主从共用传感器点云 |
| `/gps_data_flag`                                     | GPS 数据状态       |
| `/hmi/vehicle_config`                                | 车辆配置           |
| `/localization/inner/debugeskf`                      | 定位调试信息       |
| `/master_proxy_resmon`                               | 主板代理资源监控   |
| `/mcu_data_source/gga`                               | GGA 数据           |
| `/perception/em/inner/lidar_trailer_detection`       | 激光雷达拖挂检测   |
| `/perception/em/inner/occ_points`                    | OCC 点             |
| `/perception/em/inner/occ_polygons`                  | OCC 多边形         |
| `/perception/em/occ_polygons`                        | OCC 多边形         |
| `/perception/nn/lod`                                 | 感知 LOD           |
| `/psc/state_output`                                  | PSC 状态输出       |
| `/record_cmd`                                        | 录包控制           |
| `/sensorparam`                                       | 传感器参数         |
| `/SERVICE/GetDescriptor_REQ`                         | 服务描述请求       |
| `/soft/master_heartbeat`                             | 主板心跳           |
| `/software_error_slave`                              | 从板软件错误状态   |
| `/vehicle_data_flag`                                 | 车辆数据状态       |

因此切到从板后，仍然看到未前缀的 LiDAR、OCC 或状态 topic，并不表示模式没有生效。

### 3. 未纳入路由表的 topic

未在路由表中的用户自定义 topic 会保留原名称，不会自动加 `/slave/`。如果需要查看此类 topic，应在 Settings → Topics 中直接选择实际发布的名称。

以上两张表就是当前实现的完整板卡路由清单。新增或变更从板 topic 时，需要同时更新 `boardTopics.ts` 中的显式映射或共享集合；仅在数据源中发布 `/slave/...`，不会让 Lichtblick 自动识别它。

## 从板切换的实现流程

从板切换是一个全局状态变更，但每个 3D 面板会独立重建自己的订阅和渲染状态。实现流程如下：

1. 用户点击 AppBar 的 **主** 或 **从** 按钮。
2. `BoardModeToggle` 将 `main` 或 `slave` 写入应用设置 `visualization.boardMode`，并更新全局 board mode。
3. `ThreeDeeRender` 收到外部状态变化后，把模式同步给 `Renderer`；`Renderer` 清理当前 renderable，并发出 topic/schema subscription changed 事件。
4. 面板根据 `isTopicEnabledForBoardMode` 过滤不属于当前板卡的 topic，并用 `resolveBoardTopics` 重新计算订阅列表。
5. 对于成对配置，`switchBoardTopicVisibility` 将原来可见的一侧隐藏，并把可见状态迁移到目标板卡；目标配置不存在时，仅在原配置或目标配置原本可见的情况下创建它。
6. 新消息到达后，普通 topic converter 使用实际收到的 topic 生成图层；跨 topic 图层在当前板卡范围内重新建立关联。
7. 切换期间，信息覆盖层的 watched topics、可用 topics 和运行时缓存都会清理，等待播放器回填当前板卡的最新消息后再生成内容。

实现上只有一个活动板卡：`activeBoards(mode)` 返回当前选择的单个模式，而不是 `[main, slave]`。因此切换不会把两套板卡数据叠加到一个 3D 场景中。

### 规范 topic、实际 topic 和消息投影

代码内部使用规范 topic 作为配置和图层的稳定标识，收到消息时再解析实际来源：

| 实现步骤                     | 主板模式                     | 从板模式                                         |
| ---------------------------- | ---------------------------- | ------------------------------------------------ |
| `resolveBoardTopic`          | 返回规范 topic               | 返回映射表中的 `/slave/...`；共享 topic 原样返回 |
| `resolveBoardTopics`         | 解析并去重主板订阅           | 解析并去重从板/共享订阅                          |
| `resolveConfiguredTopic`     | 已知 topic 保持原名          | 已知 topic 映射到从板名；未知 topic 保持原名     |
| `isTopicEnabledForBoardMode` | 排除从板专属 topic           | 排除主板专属 topic                               |
| `projectMessagesForBoard`    | 将实际主板消息投影回规范 key | 将实际从板消息投影回规范 key                     |

这里的“投影”只改变内部查找 key，不会重写原始消息事件的 topic 名称，也不会把主板消息伪装成从板消息。共享 topic 在两种模式下都通过原始未前缀名称查找。

### topic 显隐迁移

主从成对 topic 在布局中通常各有一份配置。切换时，对每一对配置执行以下规则：

| 源配置可见 | 目标配置可见 | 切换后源配置 | 切换后目标配置 |
| ---------- | ------------ | ------------ | -------------- |
| 否         | 否           | 否           | 否             |
| 是         | 否           | 否           | 是             |
| 否         | 是           | 否           | 是             |
| 是         | 是           | 否           | 是             |

因此切换后不会因为默认布局中存在两份配置而同时显示两套数据；如果用户事先打开了目标侧配置，目标侧仍会保持可见。

## 3D 面板中的显示行为

### 普通 Topic 图层

普通 converter 仍然使用实际收到的 topic 名称。模式切换只影响订阅和显隐：

- 主模式订阅主板 topic；从模式订阅对应从板 topic。
- 3D Settings → Topics 中可以看到真实的 `/slave/...` 名称，便于排查数据来源。
- 如果只手工打开 `/slave/...`，但 AppBar 仍在主模式，该 topic 可能被板卡过滤规则排除。
- 切换模式时，成对 topic 的可见状态会迁移到目标板卡：当前可见的一侧被隐藏，目标侧继承可见状态。
- 颜色、线宽、namespace 等配置会随对应 topic 配置保留；不会因为切板重新发明一套样式。

### 跨 topic 或合成图层

部分显示不是由单个 topic 直接决定，而是由多个活动板卡输入关联后生成。常见例子包括：

- AEB 安全目标；
- 领航车模型；
- 主车/领航车历史轨迹；
- 红绿灯与停止线关联；
- 信息覆盖层；
- 智驾版本显示。

这些图层会在当前板卡边界内查找关联输入，并清理上一块板的合成结果。若从板缺少任意关键输入，不会拿主板数据补齐，整层可能不显示。

当前实现中的关键跨 topic 行为如下：

| 图层/功能           | 当前板卡输入                                                                                                | 输出或行为                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| AEB 安全目标        | 当前板卡的 `/perception/em/safety_related_obstacles`、`/perception/em/obstacles`                            | 输出固定的 `safety_aeb_targets` 合成 topic；切换和 seek 时先清理旧 marker，再发布当前帧结果 |
| 领航车模型          | 当前板卡的定位、预测和领航车输入                                                                            | 仅关联同一板卡的输入；缺少从板预测或定位时不回退到主板                                      |
| 主车/领航车历史轨迹 | 当前板卡的 `/localization/output`、`/perception/em/predictionleadervehicle`，以及共享的 `/psc/state_output` | 切板时清理历史缓存，避免上一块板的轨迹残留                                                  |
| 红绿灯与停止线      | 当前板卡的定位和红绿灯相关输入                                                                              | 板卡切换时清理最近定位/红绿灯状态，等待新板卡消息重新关联                                   |
| 信息覆盖层          | 当前板卡的底盘、定位、规划、控制和安全输入                                                                  | 内部使用稳定的覆盖层别名，不把 `/slave/` 前缀扩散到覆盖层输出                               |
| 智驾版本            | 主板 `/app_version` 或从板 `/slave/app_version`                                                             | 只有当前板卡 topic 可用时显示对应版本                                                       |

合成图层的固定别名包括：`/__lichtblick/overlay/chassis`、`/__lichtblick/overlay/planning`、`/__lichtblick/overlay/control`、`/__lichtblick/overlay/safety_control`、`/__lichtblick/overlay/safety_monitor`、`/__lichtblick/overlay/safety_guardian_alarm` 和 `/__lichtblick/overlay/safety_guardian_control`。这些是内部稳定标识，不代表数据源中必须存在同名原始 topic。

## 信息覆盖层的从板取值

信息覆盖层会按下面的规范输入寻找当前板卡数据；从板模式会对其中的板卡专属 topic 解析为对应 `/slave/...` 名称，共享 topic 仍使用原名。

| 覆盖层          | 主要规范输入                                                                                                                                                                                                                                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Chassis         | `/localization/output`、`/data_interface/chassis/chassis_info`、`/data_interface/chassis/vehicle_body`、`/psc/state_output`、`/perception/em/predictionleadervehicle`、`/v2v/localization/output`、`/sensorparam`、`/perception/em/lanes`、`/perception/nn/tlr`、`/perception/nn/tan`、`/perception/em/prediction` |
| Planning        | `/pnc/planning`、`/localization/output`、`/perception/em/lanes`                                                                                                                                                                                                                                                    |
| Control         | `/pnc/control`、`/localization/output`、`/data_interface/chassis/chassis_info`、`/data_interface/chassis/vehicle_body`                                                                                                                                                                                             |
| Safety Control  | `/pnc/safety_control`                                                                                                                                                                                                                                                                                              |
| Safety Monitor  | `/pnc/safety_monitor`                                                                                                                                                                                                                                                                                              |
| Safety Guardian | `/pnc/safety_guardian`                                                                                                                                                                                                                                                                                             |

覆盖层在切板或拖动时间轴时会清空 watched topics 和运行时值，并等待当前位置的最新消息回填。因此看到旧内容短暂消失是预期的；如果一直为空，应先检查表中的所有关键输入是否实际发布。Max/Mean 等累计偏差统计会从切换或 seek 后的新播放段重新起算，避免把未来时刻或另一块板卡的统计混入当前结果。

该行为对 MCAP 和 ebag 回放一致。indexed MCAP 在 seek 时可以按 topic 查找当前位置之前的最新消息；unindexed MCAP 仍受其全文件读入和 1GB 文件限制影响。

## 默认布局和配置版本

随应用提供的主从布局会为已支持的成对 topic 复制对应配置，保留 namespace、颜色、线宽、显隐和其他显示参数。当前内置布局版本为 **64**。布局只提供配置，不提供消息；从板 topic 未发布时，即使布局中存在对应配置也不会生成图层。

如果用户导入旧布局，面板仍会按显式路由表处理 topic。未知 topic 不会被猜测映射，避免把某个普通 topic 错误地当作从板数据。

## 从板图层看不到时的排查

| 现象                           | 常见原因                                 | 检查方法                                               |
| ------------------------------ | ---------------------------------------- | ------------------------------------------------------ |
| 找不到“从”按钮                 | AppBar 被隐藏，或当前界面不是完整主界面  | 恢复顶部 AppBar；该按钮不会因无数据自动消失            |
| 点击“从”后全部为空             | 数据源没有 `/slave/...` 消息             | 在 Topics/Raw Messages 中确认 schema 和消息频率        |
| 只有部分图层消失               | 对应从板 topic 未发布，或被隐藏          | 搜索对应 `/slave/...` topic，展开 namespace 并打开显隐 |
| 共享 LiDAR/OCC 仍显示          | 该 topic 属于主从共用                    | 检查它是否在未前缀共享清单中；这是预期行为             |
| 手工勾选 `/slave/...` 仍不显示 | 当前仍为主模式，板卡过滤会排除从板 topic | 先切换 AppBar 到 **从**                                |
| AEB/轨迹/红绿灯不显示          | 跨 topic 关联输入不完整或时间不在同一帧  | 检查从板定位、感知、规划等全部依赖，并播放几帧         |
| 主题存在但画面为空             | TF、消息时间或坐标系不满足 3D 显示条件   | 检查 frame、TF 链和当前时间点                          |
| 切换后仍像是上一块板           | 旧数据仍在当前帧，或回放尚未推进         | 播放/拖动时间轴；Renderer 会在切换时清理旧缓存         |

## 使用边界

- 当前只能选择主板或从板其中一套，不能在一个 3D 面板中叠加两套板卡结果。
- 从板数据必须由 Bridge、录包或云端数据源实际提供；Lichtblick 不负责补录或推断。
- 未纳入显式路由表的自定义 topic 不会自动映射到 `/slave/...`。
- 主从共用 topic 仍使用未前缀名称，不能仅凭 topic 是否包含 `/slave/` 判断当前模式。
- 具体从板能力以本文“从板自有 topic”和“主从共用 topic”两张完整清单为准；清单之外的 topic 需要结合实际数据源确认。

## 技术备注

- 模式键为 `AppSetting.BOARD_VIEW_MODE = "visualization.boardMode"`，默认值为 `main`。
- `boardTopics.ts` 负责显式映射、共享 topic 判断、订阅过滤、消息投影和 topic 可见状态迁移。
- `ThreeDeeRender` 将模式同步给 Renderer；Renderer 切换时清理 renderable 并触发订阅重建。
- 信息覆盖层和 SceneExtension 在消费边界解析当前板卡输入，输出仍使用稳定的合成 topic，避免把 `/slave/` 直接传播到所有内部逻辑。
- 本页已经包含用户排查所需的完整路由、订阅、显隐迁移、缓存清理和合成图层说明；代码入口见本页 frontmatter 的 `source_paths`。
