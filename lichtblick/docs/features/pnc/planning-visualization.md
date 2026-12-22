---
status: draft
owner: AI
source_paths:
  - dump/0271-pnc_planning.json
  - dump/0153-v2v_pnc_planning.json
  - dump/0944-debug_tool_viz_planning_debug.json
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/obstacleDecisionCache.ts
  - packages/mcap-support/src/parseProtobufSchema.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/EgoVehicles.ts
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-web/public/autodrive-layouts.json
  - proto/inter/interface_msgs/planning_msgs/proto/{Planning,LaneChangeStatus,ObstacleDecision,ParkingSpace}.proto
last_updated: 2026-10-13
---

# 规划轨迹/路径可视化

PNC 规划模块的 3D 可视化，展示规划轨迹、路径点、障碍物决策等核心数据。

## 数据类型

- `planning_msgs.msg.Planning` → `visualization_msgs.msg.MarkerArray`（自车 + V2V）

> 使用 MarkerArray 输出而非 SceneUpdate，利用 `ns` 字段实现面板中 topic 子元素独立显隐控制。

## viz/planning_trajectory

Topic: `/pnc/planning`，显示规划输出的完整轨迹与路径。

默认 PNC 3D 视图会由前端在 renderer 内部本地派生 `ego_model` marker 显示层，作为自车车体基准，不再依赖后端发布 `/debug_tool/viz/ego_model`。自车扩展订阅自车 `/hmi/vehicle_config` 和 `/perception/em/inner/lidar_trailer_detection`；坐标树由标准 TF 数据源维护。当前语义为：

- `tractor` 固定为 `frame_id="vehicle"` 下的红色半透明主车 cube
- `trailer` 的长度和显示权由自车 `/hmi/vehicle_config.{vehicle_length,towing}` 决定；仅当 `towing=1` 时显示，V2V HMI 配置不参与自车模型
- `/perception/em/inner/lidar_trailer_detection.angle` 只决定挂车铰接角；检测失效或超时后按零角显示

### 数据规模

| 数据项               | 数量      | 覆盖范围     | 点间距             |
| -------------------- | --------- | ------------ | ------------------ |
| trajectory_point     | 119       | 约 110m      | ~0.93m             |
| candidate_trajectory | 通常 3 条 | 由 EUDM 输出 | 按各候选轨迹点序列 |
| path_point           | 160       | 约 160m      | ~1.0m              |
| obstalce_decision    | 1         | -            | -                  |

### Marker 结构

每个子元素使用独立的 `ns` 作为面板中的分组键，可展开后独立控制显隐：

| ns                | type                                  | 用途                                                                                                                                                                                 | 数据来源                                                   |
| ----------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| `path`            | 4 LINE_STRIP                          | 规划主路径线                                                                                                                                                                         | path_point[].{x,y}                                         |
| `path_anchor`     | 7 SPHERE_LIST                         | 稀疏路径锚点                                                                                                                                                                         | path_point[] 抽样                                          |
| `traj`            | 4 LINE_STRIP                          | 规划轨迹线                                                                                                                                                                           | trajectory_point[].path_point.{x,y}                        |
| `candidate_traj`  | 4 LINE_STRIP + 9 TEXT_VIEW_FACING                          | EUDM 候选轨迹与 cost 小字标签；按 cost 升序最多显示三条                                                                                                                                              | candidate_trajectory[].trajectory_point[].path_point.{x,y} |
| `parking_space`   | 4 LINE_STRIP                          | 有效停车位的闭合边界；仅 `id >= 0` 且至少三个 polygon 点时输出                                                                                                                       | parking_space.{id,polygon[]}                               |
| `planning_info`   | 9 TEXT_VIEW_FACING                    | 规划关键参数标签                                                                                                                                                                     | 元数据字段                                                 |
| `main_decision`   | 10 MESH_RESOURCE + 9 TEXT_VIEW_FACING | 参考 Dreamview Plus 的主决策分组；当前由 `estop` / `temporary_stop_request` / `reach_destination_stop` / `pull_over_hold_req` / `lane_change_status` / `lateral_shift_obstacle` 合成 | ego-level planning 字段                                    |
| `object_decision` | 10 MESH_RESOURCE + 5 LINE_LIST        | 参考 Dreamview Plus 的障碍物决策分组；仅包含 STOP / FOLLOW / OVERTAKE 的 fence / icon，以及 OVERTAKE 的关联线                                                                        | obstalce_decision[].\*                                     |

每条 Planning 消息复用稳定的 namespace/ID；通过 topic-local identity diff 精确删除上一帧中消失的 marker。

### 配色方案

参考 debug_tool/viz/planning_debug MarkerArray 的渲染风格：

| ns              | type                      | 渐变                                                                                                                                                                           | alpha      | scale/thickness                              | 数据来源                          |
| --------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | -------------------------------------------- | --------------------------------- |
| path            | LINE_STRIP (4)            | 青绿色 (0.01,0.82,0.76)                                                                                                                                                        | 0.85       | 0.35                                         | path_point[]                      |
| path_anchor     | SPHERE_LIST (7)           | 青绿→浅青渐变                                                                                                                                                                  | 0.52       | 0.14                                         | path_point[] 抽样                 |
| traj            | LINE_STRIP (4)            | 蓝→红速度渐变                                                                                                                                                                  | 0.50       | 1.30                                         | trajectory_point[].v              |
| candidate_traj  | LINE_STRIP (4)            | cost 升序分别使用粉色 / 绿色 / 亮青蓝；不透明度依次为 80% / 45% / 40%                                                                                                              | 0.80 / 0.45 / 0.40 | 0.11～0.25                                   | candidate_trajectory[].cost       |
| main_decision   | MESH_RESOURCE + TEXT      | 主停车使用 `fence-main-stop.png` + `main-stop.png`，并在贴图后补一层窄长方体 fence；变道使用 Dreamview `change-lane-left/right.png`；文字标签补足现有 proto 缺失的 stop reason | 贴图 alpha | fence 0.35m × 11.625m × 3m，icon 18px × 18px | `estop` / `lane_change_status` 等 |
| object_decision | MESH_RESOURCE / LINE_LIST | STOP/FOLLOW/OVERTAKE 直接使用 Dreamview object decision PNG，并在贴图后补一层窄长方体 fence；YIELD、NUDGE、IGNORE 和未知值不输出 marker                                        | 贴图 alpha | fence 0.35m × 11.625m × 3m，icon 18px × 18px | `obstalce_decision`               |

**设计理由**:

- path 改成较细的青绿色参考路径线，减少与 traj 的遮挡区域
- traj 保留蓝→红速度渐变，并维持略宽于 path 的主执行轨迹层级
- traj 点位额外抬高 `z=0.1m`，配合 renderOrder 排序，避免与 path 共面时出现闪动
- `parking_space` 沿用原 debug_tool 的绿色闭合轮廓，但只有 proto 标记为有效的停车位才显示，避免空默认值在原点生成伪几何。
- traj 按速度从蓝到红渐变，低速更冷、高速更热
- candidate_traj 先过滤无有效折线的候选，再按 cost 从小到大稳定排序并最多取三条；按 cost 排名分别显示粉色 / 绿色 / 亮青蓝，线条 alpha 分别为 0.8 / 0.45 / 0.4，最小 cost 的线宽最高。候选线宽为原来的 50%（`0.11～0.25m`），按 cost 升序分层为 `z=1.5 / 1.4 / 1.3m`，最低 cost 候选最高，高于执行轨迹的 `z=0.1m` 和通常 `z=1m` 的领航车预测轨迹。领航车轨迹采用原始 z 加 `1m`；候选的固定高度以原始车体平面 z=0 为展示约定。
- 每条候选附带同色、不透明的 `cost=0.00` 小字标签（14px；世界字号回退 `0.26m`），锚点沿各自点列的 25% / 50% / 75% 位置插值并抬至各自轨迹上方 `0.15m`（z=`1.65 / 1.55 / 1.45m`），减少三条重合轨迹的标签重叠。标签和线共用 `candidate_traj` namespace，随候选同步更新、隐藏和删除；无有限 cost 时显示 `cost=N/A`。
- candidate_traj 使用独立 namespace，旧 schema 不包含 field 52 时不会生成任何 marker
- 对齐 Dreamview Plus 的两层概念：`main_decision` 负责 ego-level 决策提示，`object_decision` 负责障碍物级决策提示
- 主决策和障碍物决策都直接复用 Dreamview 原始 PNG 资源，避免继续手绘近似版导致“看不清”
- 现有 planning proto 没有 Apollo 那种独立 `mainDecision.stopReason/changeLaneType` 结构，因此 `main_decision` 只能由现有字段合成，语义粒度弱于原版 Dreamview
- 变道主决策只依赖 `lane_change_status.status`（`2=PREPARE`、`3=LANE_CHANGE`）或明确的 lateral shift；`target_lane_id` 仅为目标参考线元数据，不能单独推断变道。
- 有贴图的 decision fence 会在 Dreamview 原始贴图后再补一层约 `0.35m` 厚的窄长方体，避免侧视时整块 fence 因为只是一个面而消失
- object decision icon 额外启用 billboard，并通过屏幕空间固定尺寸保持约 18×18px；尺寸由 converter 的 `scale` 传入，避免在 renderer 里写死通用常量
- object decision 的障碍物关联虚线整体再抬高约 `0.45m`，避免和 `traj` 的 `z=0.1m` 主轨迹层互相遮挡
- object decision 的障碍物关联虚线仅对 `OVERTAKE` 绘制；YIELD 不生成 fence，因此也不生成关联线
- 仅 `decision_type == 1/2/4`（STOP/FOLLOW/OVERTAKE）会进入 object decision 渲染；YIELD、NUDGE、IGNORE 和未知值在读取 fence 坐标前直接跳过
- `ObstacleDecision.fence_point` 在协议中是可选字段；object decision 只在 `x`、`y` 都是有限数值时渲染，缺失或非法坐标直接跳过，绝不能以原点作为默认 fence。
- 当 `obstalce_decision` 只短暂丢一两帧时，converter 会在当前 topic 上短暂保留上一帧 object decision（300ms），跨过规划空洞，减少 fence/icon 闪烁

### 轨迹渐变算法

119 个轨迹点按 `trajectory_point[i].v` 映射颜色：

- lowSpeedColor: `{r:0.16, g:0.42, b:1, a:0.72}`
- highSpeedColor: `{r:1, g:0.2, b:0.08, a:0.72}`
- 以当前轨迹的 `min(v)` 和 `max(v)` 做归一化，速度越高越偏红

### planning metadata 文本标签

位置贴近轨迹起点侧后方（低字号单行），显示规划关键状态：

```
PLAN Xkm/h  stage:X  scenario:X  lane:X→X  err:X
```

### 字段释义

| 字段              | 含义           | 示例值    | 编码说明                                                                |
| ----------------- | -------------- | --------- | ----------------------------------------------------------------------- |
| scenario_type     | 场景类型       | 0         | 0=UNKNOWN                                                               |
| stage_type        | 阶段类型       | 1         | 规划阶段                                                                |
| trajectory_type   | 轨迹类型       | 0         |                                                                         |
| lane_id           | 当前车道       | 0         |                                                                         |
| target_lane_id    | 目标车道       | 0         |                                                                         |
| total_path_length | 路径总长       | 82.1m     |                                                                         |
| total_path_time   | 路径总时间     | 8.0s      |                                                                         |
| target_speed      | 目标速度       | 0         | m/s                                                                     |
| is_replan         | 是否重规划     | false     |                                                                         |
| error_code        | 错误码         | 0         |                                                                         |
| obstacle_id       | 目标障碍物 ID  | 1         | 与 `/perception/em/obstacles.em_obstacle[].id` 关联，用于回查障碍物本体 |
| decision_type     | 障碍物决策类型 | 2         | 以自有 proto 为准：`1=STOP, 2=FOLLOW, 3=YIELD, 4=OVERTAKE, 5=NUDGE`     |
| fence_point       | 决策栅栏位置   | {x, y, z} | 可选；仅 x/y 为有限数值时绘制，z 缺失时按 0 处理                        |
| fence_heading     | 栅栏朝向       | 弧度      | 与规划参考方向一致                                                      |

Ebag/MCAP 播放时以文件内嵌 descriptor 为准，不依赖仓库本地 proto。新版 PNC descriptor 中由 `uint32` 改成 enum 的目标字段会解析为枚举名字符串；旧 descriptor 的对应字段继续保持数字并走旧值映射。`target_lane_id` 与 `lane_id` 的差异不表示变道状态；变道展示以 `lane_change_status` 为准。

### 决策图标约定

| decision_type | 标签     | 图标                |
| ------------- | -------- | ------------------- |
| 0             | IGNORE   | 不展示              |
| 1             | STOP     | 八边形 stop 符号    |
| 2             | FOLLOW   | 双 chevron 跟随符号 |
| 3             | YIELD    | 不展示              |
| 4             | OVERTAKE | 双箭头超车符号      |
| 5             | NUDGE    | 不展示              |
| 其他          | DEC-n    | 不展示              |

### trajectory_point 子字段

| 字段          | 含义       | 示例值          |
| ------------- | ---------- | --------------- |
| x, y, z       | 坐标       | 自车坐标系，z=0 |
| theta         | 航向角     | 弧度            |
| kappa         | 曲率       | 1/m             |
| dkappa        | 曲率变化率 |                 |
| ddkappa       | 曲率二阶导 |                 |
| s             | 累计弧长   | m               |
| v             | 期望速度   | m/s             |
| a             | 期望加速度 | m/s²            |
| relative_time | 相对时间   | s               |

## v2v_planning_overlay

Topic: `/v2v/pnc/planning`，显示他车规划状态。

> V2V 规划数据 trajetory_point 和 path_point 通常为空（仅元数据），不适合 3D 可视化，使用 Overlay 文本展示。

### 配置

```yaml
topic: /v2v/pnc/planning
width: 640
height: 20
fg_color: { r: 0.8, g: 0.4, b: 1.0, a: 1.0 }
```

### text 排版

```
V2V[E2521_2220] Plan | stage:X scenario:X | speed:X path:Xm | lane_change:X turn:X error_code:X
```

## 性能考量

- 119 轨迹点 + 160 路径点仍是高密度数据，但 path 锚点已抽样，减少主视图负担；候选轨迹固定最多三条，避免未来接口增加候选数量后无界增长
- SPHERE_LIST 只保留稀疏锚点，主路径改为 LINE_STRIP，更适合长路径观察
- 通过稳定 marker ID 更新当前帧，并对消失的 namespace/ID 发出精确 DELETE；候选线与 cost 标签同步清理
- ego 车体由前端派生 topic 常驻显示，只额外依赖挂车检测订阅

## 清空机制

- `planningMarkerIdentitiesByTopic` 按 topic 追踪上一帧 marker 身份，当前快照缺少的线及 cost 标签在同一 MarkerArray 中发出 DELETE。
- `object_decision` 的短缺帧单独由 300ms lifetime 容忍；候选线与标签不保留缺失帧。seek/切换数据源的可见 marker 清理由 3D Marker 管道负责。

## 与其他可视化的关系

| 关联模块                   | 关系                                                                  |
| -------------------------- | --------------------------------------------------------------------- |
| ref_lines                  | 规划路径基于参考线生成，参考线是地图/路由的几何表达                   |
| control_overlay            | 规划输出 target_speed/trajectory 作为 control MPC 的参考              |
| safety_monitor             | 规划异常 (error_code!=0) 触发安全监控                                 |
| predicted_trajectory_topic | 规划的 trajectory 经 MPC 重采样后变为 control 的 predicted_trajectory |
