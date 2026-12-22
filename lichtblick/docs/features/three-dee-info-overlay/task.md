# 信息覆盖层着色需求（2026-09-24 细化）

> **实现状态（2026-09-24）**：全部规则已落地于 `legacyInfoOverlay.ts`，测试见 `legacyInfoOverlay.test.ts`，规则同步至 `impl.md §4.5` 与 user-guide。除 #10（保持现状不改）外均已实现。

> 实现位置：`packages/suite-base/src/panels/ThreeDeeRender/legacyInfoOverlay.ts`
> 现有行级色常量：`LEGACY_OVERLAY_COLOR_ERROR = #ff0000`（红）、`LEGACY_OVERLAY_COLOR_WARNING = #ff8000`（橙）。
> **颜色口径已确认（2026-09-24）**：不新增黄色，笔记中的"黄色"一律复用现有橙 `LEGACY_OVERLAY_COLOR_WARNING`，"红色"用 `LEGACY_OVERLAY_COLOR_ERROR`。
> 行级着色只能整行变色，无法只给行内某个数值着色。

# Chassis 卡（/__lichtblick/overlay/chassis）

## Localization

| # | 显示行（现状） | 字段来源 | 变色条件 | 状态 |
|---|---|---|---|---|
| 1 | `global state: N` | `/localization/output` → `global_localize_state` | `!== 10` → 橙。**proto 依据已确认**：`localization_msgs/proto/LocalizeOutput.proto:18` `AhrsStatus` 0~10，10=`AHRS_FUSE_ALL_GOOD` 唯一就绪态，前端 `!==10` 判定正确；建议顺带把值改为枚举名显示 | ✅ 规则/proto 均已确认 |
| 2 | `v: ..., a: ... m/s2` | `/localization/output` → `local_localize_result.linear_acceleration_in_vehicle.x` | `a < 0`（减速）→ 橙；整行变色 | 🔧 待实现 |
| 3 | `HNP status: N` | `/data_interface/chassis/vehicle_body` → `hnp_work_status`（uint8，proto2 `VehicleBodyInfo.proto:63`） | **实测已确认用 `VehicleBodyInfo.HnpStatus`**（`dump/pnc` 95577 条样本：自车 5908 条全为 3=HNP_CONTROL，自车录单中不会出现非法值；若按 `ICAKey.HnpWorkStatus` 则 3 无定义。v2v 前车为 1=HNP_REJECT）。建议染色：CONTROL/READY 正常，REJECT/FAILURE → 红，MRM_1~3 → 橙，OFF → 弱化；显示改为枚举名（对齐 C++ `getHnpWorkStatusName`，见 dump/color.md） | 🔧 待实现（枚举已定） |

## Lead Vehicle Info

| # | 显示行（现状） | 字段来源 | 变色条件 | 状态 |
|---|---|---|---|---|
| 4 | `global state: N`（V2V 分支） | `/v2v/localization/output` → `global_localize_state` | 与自车同规则：`!== 10` → 橙（现无颜色，legacyInfoOverlay.ts:1618）。**实测**：ego 11992 条、v2v 2970 条本段全为 10（规则可直接实现，异常包再验证） | 🔧 待实现（规则已定） |
| 5 | `v: ..., a: ... m/s2`（Prediction 分支） | `predictionleadervehicle` → `perception_obstacle.v2v_chassis_acceleration` | 同 #2：`a < 0` → 橙（与自车规则保持一致） | 🔧 待确认是否纳入 |

## 其他

| # | 显示行（现状） | 字段来源 | 变色条件 | 状态 |
|---|---|---|---|---|
| 6 | `Emlane source: ..., quality: ...` | `/perception/em/lanes` → `common_header.common_frame_id` / `common_header.sequence_num`。**来源链**：`"hdmap"` 不是前端/C++ debug tool 生成的——Header.proto:34 中 `common_frame_id` 是无枚举自由字符串，由 perception EM 生产端自行写入；C++（cpp:465）与前端（legacyInfoOverlay.ts:1676）都只是透传显示。⚠️ 该字段被不同模块复用存不同语义（如 cpp:2069 vld 用它传 model_fov），值域只能问 EM 团队 | **规则已确认（2026-09-24）**：`source != "hdmap"` → 橙；quality 冻结（窗口内 sequence_num 不递增）→ 红。实测 925 条全为 `hdmap`，正常态不触发 | 🔧 可实现 |

# Planning 卡（/__lichtblick/overlay/planning）

| # | 显示行（现状） | 字段来源 | 变色条件 | 状态 |
|---|---|---|---|---|
| 7 | `IPTS_function_mode: ...` | `/pnc/planning` → `ipts_function_mode`。**proto 依据已确认**：`planning_msgs/proto/Planning.proto:77` `IptsFunctionMode` 0 NULL / 1 LANE_CRUISE / 2 PLATOON_FOLLOW / 3 VEHICLE_FOLLOW / 4 MRC，与前端 `getPlanningIptsFunctionModeName` 完全一致 | **实测**：1175 条全为 2=PLATOON_FOLLOW。建议：`NULL(0)` → 红；`MRC(4)` → 橙；1/2/3 正常。❓ 仅剩"NULL/MRC 标色"需产品确认 | 🔧 等值映射确认 |
| 8 | `lat_shift id: ... dir: ... dis: ...` | `/pnc/planning` → `lateral_shift_obstacle.id / direction / distance`。**proto 依据已确认**：`planning_msgs/proto/LateralShiftObstacle.proto` `Direction` 0 NONE / 1 LEFT / 2 RIGHT，与前端一致 | **实测**：direction=NONE 1043 / RIGHT 132，distance 0~0.57m。建议：`direction !== NONE` → 橙；dis 数值小属正常，红线意义不大。❓ 是否还要叠加 dis 阈值需 PNC 定义 | 🔧 等阈值 |
| 9 | `EPB: ..., HORN: ...` | `/pnc/planning` → `epb_request`、`horn_request`。**C++ 依据已确认**：`planning_debug_tool.cpp:3207` 原文即 `1→TRUE / 2→FALSE / else INVALID`、horn `0 NONE/1 ELECTRIC/2 AIR`——前端映射与 C++ 完全一致，不再是猜测 | **实测**：1175 条 epb_request 全为 2=FALSE。规则：`TRUE` → 红；`INVALID` → 橙；`FALSE` 不变色 | 🔧 待实现（依据已闭环） |
| 10 | `error_code: ...` | `/pnc/planning` → `error_code`（fixed64 位掩码）。**位表依据已找到**：`~/work/rviz/rviz_data_bridge-develop/rviz_data_bridge/debug_tool/common/alarm/alarm.h` `ErrorTypeString()` bit0~40 全表，前端 `PLANNING_ERROR_ENTRIES`(bit0~43) 已对齐（41~43 为新版 Occ/MultiCandi 位）。可分组：bit0~21/32~33/41~42=上游数据 Lost/Delay（轻），bit22~31/34~40/43=Decider/Optimizer/ReferenceLine 失败（重） | **已确认（2026-09-24）**：不做轻/重位分级，保持现有"非 0 → 红"逻辑不改（实测常亮的 RoutingLost 等位接受常红） | ✅ 维持现状 |

# Control 卡（/__lichtblick/overlay/control）

| # | 显示行（现状） | 字段来源 | 变色条件 | 状态 |
|---|---|---|---|---|
| 11 | `accelerate: ... m/s2` | `/pnc/control` → `acceleration` | **已确认（2026-09-24）**：阈值不收紧，`a < 0` → 橙 按原需求实现，接受常橙（本段实测 85% 时间为负，属正常减速工况） | 🔧 可实现 |
| 12 | `EPB brake: ...` | `/pnc/control` → `parking_brake`（===1 为 true）。**C++ 依据已闭环**：`planning_debug_tool.cpp:4117` 原文 `==1 → true else false`，前端与 C++ 一致 | **实测**：5966 条全为 `2`（=false）。规则：`true` → 红 | 🔧 待实现（依据已闭环） |
| 13 | `gear cmd / steering / steering_actual` | `/pnc/control` → `gear_position`、`steering`；`chassis_info` → `steer_angle_actual`。**C++ 依据**：cpp:4125 gear `1P/2R/3N/4D/else unknown` 与前端一致；⚠️ cpp:4138 `steering_actual` 直接按 `°` 输出**未做 rad→deg 换算**（C++ 版口径 bug；实测该字段为 rad：max ≈1.6 rad ≈ 91.9°），前端 `*180/π` 正确，不向 C++ 对齐 | **阈值已确认（2026-09-24）**：`\|steering\| > 70°` 或 `\|steering_actual\| > 70°` → 红（大于 70 即认为有问题；gear cmd 不参与着色）。实测本段指令 max 110.4°/actual max 91.9° 会触发，符合预期 | 🔧 可实现 |
| 14 | `steering offset: ... °` | `/pnc/control` → `debug.lateral_debug.steering_offset`。**口径已确认（2026-09-24）**：该值为**方向盘零点偏移**，大于 3 意味着需要重新标方向盘零位 | `\|offset\| > 3` → 红（语义=提示"方向盘需重新标零"）。实测本段中位 6.39°、全程 >3——该录包确实处于需标零状态，常红是正确行为不是误报 | 🔧 可实现 |
| 15 | `estimated mass / estimated mass(ebs)` | `/pnc/control` → `vehicle_mass`；`vehicle_body` → `vehicle_mass_kg`（两行同卡相邻）。**阈值已确认（2026-09-24）**：`\|Δ\| > 5000kg` 即认为有问题 | `\|vehicle_mass − vehicle_mass_kg\| > 5000kg` → 红（两行同步变色，或拆行显示 Δ 值）。实测本段 Δ≈1.77t 不触发，符合预期 | 🔧 可实现 |

# pub delay 时间基准

**现状**：`pub delay = 消息 receiveTime − common_header.timestamp_sec`（`formatPubDelay`，legacyInfoOverlay.ts:269）。回放时 `receiveTime` 是播放器读取消息的机器时间，delay 反映的是解析/回放耗时，不是真实发布延迟；代码注释（:199-201）说明当初刻意对齐 C++ `NowInSeconds()`。

**需求**：改用数据内时间作为"当前时间"基准。

**方案（口径已确认 2026-09-24）**：`now = 前一条 /localization/output 的 common_header.timestamp_sec`——直接取前一个 localization 的时间；若 localization 超时/断流，仍取**最近可用的那一条（前一个）**的时间继续计算，不清空、不回退机器时间。`delay = now − 本消息 common_header.timestamp_sec`。涉及改动点：
- planning（:1267）、control（:1175）两处 pub delay：`receiveTimeSec` 参数换成"前一条 localization 时间"
- chassis localization 行（:1526）：按同规则取自己前一条 localization，delay 变为两帧 localization 间隔意义上的值（≈0/负周期），显示语义上可接受
- 需要 retained state：按 `startFrame()`/seek 规则维护最后一条 localization 的 `timestamp_sec`（extension 侧已有 localization retained 逻辑可复用）
- `Sensorparam DelayTime` 与 `getFrameNowSec`（:202）：同步改用该 localization 时间作 now，保持卡内时间口径一致

**实现细则**：
1. delay 为负（消息比所取 localization 新）时照常显示负毫秒，不做截断——负值本身说明取到的是同帧/更新帧 localization，便于排查
2. localization 从未收到过时，全部 pub delay 显示 `—`（现有 `formatPubDelay` 的 undefined 行为）
3. 回放 seek 后按 retained state 清空规则重新累积，不得残留上一段时间

# C++ 对标源结论（~/work/rviz/cc/planning_debug）

- **C++ overlay 无逐行变色**：chassis/planning/control 三张卡整段单一橙色 `fg_color(0.96, 0.22, 0.06)`（cpp:3624/3308/4174）。本轮所有"变色"需求都是 C++ 没有的前端新增，不存在"向 C++ 对齐颜色"一说，只需向 C++ 对齐**字段口径**
- **字段口径核对**：Emlane source=`common_frame_id`、quality=`sequence_num`（cpp:464-465）与前端一致；`IptsFuncModeReq` 0/1/2 映射（cpp:3382）与前端一致；HNP 仅输出 int 无颜色；control 首行命名 `estimated mass(soc)`（cpp:4143），前端写的是 `estimated mass`，可顺带对齐
- **delay 口径**：C++ `pnc::Time::NowInSeconds()` 是节点 ROS 时钟；实车在线=真实墙上时间，前端回放环境退化成机器时间——**印证用户笔记的判断**，改用 localization 数据内时间是回放场景下的正确替代
- **C++ 已知 bug 不对齐**：`steering_actual` 未做 rad→deg（cpp:4138），前端换算才是对的

# 汇总待确认清单（2026-09-24 基于 dump/pnc 实测更新）

**实测已澄清（不再是疑问）**：HNP 枚举版本（#3=HnpStatus）、em_lanes source 当前值（#6=hdmap）、epb_request 常态值（#9=2）、control parking_brake 常态值（#12=2）、gear/steering/mass/acceleration 的实际分布（#11/#13/#15）、ego/v2v global state 本段恒为 10（#1/#4/#5）。

**proto 已澄清（不再是疑问）**：IptsFunctionMode（#7）、LateralShiftObstacle.Direction（#8）、HornRequest 注释（#9）、AhrsStatus 0~10（#1/#4）——前端现有映射与 `proto/inter/interface_msgs` 一致；HNP 枚举版本（#3=HnpStatus）由 dump 实测确认。全树核查补充：steering 单位 deg 左正右负（Control.proto:22）、parking_brake 语义注释（Control.proto:29）、GearBoxInfo 枚举（gearMap 一致仅缺 0=UNKNOWN）；**全树不存在** EPB 枚举、planning/control error_code 位表、em_lanes source 值域（Header.common_frame_id 为自由字符串），这些 proto 给不出答案。

**仍需人工确认**：

1. ~~颜色口径~~ → **已确认**：不新增黄色，统一复用前端现有红 `#ff0000` / 橙 `#ff8000` 两档
2. ~~Emlane source 值域~~ → **已确认**：默认 `!= "hdmap"` → 橙（#6），quality 冻结 → 红
3. **IPTS_function_mode 异常映射**（#7）：按默认建议实现（NULL→红、MRC→橙），验收时如有异议再调
4. **lat_shift 危险定义**（#8）：按默认建议实现（非 NONE→橙，dis 不设阈值），验收时如有异议再调
5. ~~planning error_code 位表与分组~~ → **位表已在 alarm.h 找到**；**已确认不做轻/重分级，保持"非 0 → 红"不改**（#10）
6. ~~epb_request / parking_brake 枚举语义~~ → **C++ 原文已确认**（#9/#12：`planning_debug_tool.cpp:3207/4117`，1=TRUE/engaged，2=FALSE/released），无需再索要
7. ~~大转角阈值~~ → **已确认**：`|steering| / |steering_actual| > 70°` → 红（#13）
8. ~~steering offset ±3 口径~~ → **已确认**：offset 是方向盘零点偏移，>3 = 需重新标零，标红（#14）
9. ~~mass 差阈值~~ → **已确认**：`|Δ| > 5000kg` 即有问题，标红（#15）
10. ~~acceleration 负值阈值~~ → **已确认**：不收紧，`a < 0` → 橙 按原需求实现（#11）
11. ~~delay 基准~~ → **已确认**：now 直接取前一条 localization 的 `timestamp_sec`，超时也取最近可用的前一条；负值照常显示，无 localization 时显示 `—`（详见"pub delay 时间基准"节）

## 追加（2026-09-24）：编队 inter dist 区间判定

`THW/speed diff/inter dist` 行的 `inter dist = /pnc/planning.join_platoon_status.front_bumper_distance`（`JoinPlatoonStatus.proto` 字段 4，自车与前车保险杠间距，m；dump 实测 4.83~27.33）。**已确认**：`< 4m` → 红（追尾风险），`> 30m` → 橙（队距过大），区间内或字段缺失不判定。仅编队模式该行存在，随整行着色。实现 `getPlatoonInterDistColor`。
