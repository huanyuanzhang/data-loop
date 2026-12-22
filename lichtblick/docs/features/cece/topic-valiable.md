---
status: draft
owner: AI
source_paths:
  - packages/suite-web/public/custom-ros2-msgs.json
  - packages/suite-base/src/panels/StatusPanel/index.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/legacyInfoOverlay.ts
  - dump/pavaro_record_0_2026-06-22-17_13_14_2026-06-22-17_14_14_dump/
last_updated: 2026-07-20
---

# 车辆状态监控 Topic 与字段清单

本文根据原始需求、当前消息定义、样例录包和现有前端实现，记录每个需求应该取哪些字段、字段如何使用，以及当前缺失的字段。

本文中的“字段存在”只表示在仓库消息定义或样例录包中发现了字段，不代表该字段已经足以完成业务判定。

## 一、状态判定约定

| 状态 | 展示颜色 | 使用条件 |
| --- | --- | --- |
| 正常 | 绿色 | 字段明确表示正常，且 Topic 持续有数据 |
| 预警 | 黄色 | 数据仍然可用，但频率、延迟、资源或参数接近/超过预警阈值 |
| 故障 | 红色 | 明确故障标志、故障码、硬件异常、进程异常或安全功能触发 |
| 断流 | 红色 | Topic 存在，但超过约定时间没有新消息 |
| 待接入 | 灰色 | 当前数据源中没有对应 Topic 或上游尚未提供协议 |
| 数据异常 | 灰色/黄色 | Topic 存在，但字段缺失、类型错误或数值无效 |

状态表主视图统一展示：

```text
名称 | 状态 | 错误原因
```

正常状态不展示错误原因；故障、预警、断流、待接入和数据异常必须展示原因。点击异常项后，再展示故障码、异常触发时间、最近消息时间、数据链路和原始字段。

状态优先级建议为：

```text
故障 > 断流 > 预警 > 数据异常 > 待接入 > 正常
```

“待接入”表示协议或数据源缺失，不应直接等价为车辆故障。

## 二、车辆与传感器状态

| 需求项 | Topic | 应取字段 | 字段使用方式 | 当前情况 |
| --- | --- | --- | --- | --- |
| 9V5R3L 状态 | 未发现明确 Topic | 无 | 需要布尔故障标志、状态枚举或故障码；正常显示绿色，故障显示红色 | 缺少字段，不满足 |
| OBU 状态 | `/diagnosis_output` | `diagnosis_out_obu_err` | `false` 显示“正常”；`true` 显示“故障”，原因显示字段名和值 | 字段存在，可完成基础判定 |
| PBOX 状态 | `/diagnosis_output` | `diagnosis_pbox_flt` | `false` 显示“正常”；`true` 显示“故障” | 字段存在，可完成基础判定 |
| 前向雷达 | `/diagnosis_output` | `fr_radar_fault`、`diagnosis_out_radar_front_err`、`diagnosis_front_4d_radar_flt` | 任一明确故障字段为 `true` 时显示故障；详情中列出触发字段 | 字段存在，需要统一语义 |
| 角雷达 | `/diagnosis_output` | `crfr_radar_fault`、`crfl_radar_fault`、`crrl_radar_fault`、`crrr_radar_fault`、`diagnosis_out_cr_fl_err`、`diagnosis_out_cr_fr_err`、`diagnosis_out_cr_rl_err`、`diagnosis_out_cr_rr_err` | 按左前、右前、左后、右后聚合；不能把多个字段直接拆成无业务含义的列表 | 字段部分存在，需要建立映射 |
| 前向激光雷达 | `/diagnosis_output` | `lidar_front_fault`、`diagnosis_out_lidar_front_err`、`diagnosis_out_lidar_front_blind_err` | 故障字段用于红色状态；盲区字段可作为单独原因 | 字段存在，需要确认字段优先级 |
| 侧向激光雷达 | `/diagnosis_output` | `diagnosis_out_sidelidar_left_err`、`diagnosis_out_sidelidar_right_err` | 左右侧分别展示；字段为 `true` 时显示故障 | 字段存在 |
| INS 状态 | `/diagnosis_output` | `diagnosis_out_ins_err` | `true` 显示定位传感器故障；详情展示字段值和最近消息时间 | 字段存在 |
| GNSS 状态 | `/diagnosis_output` | `diagnosis_out_gnss_err` | `true` 显示故障；不能仅凭 Topic 存在判定正常 | 字段存在 |
| 车辆底盘状态 | `/diagnosis_output`、底盘消息 | `diagnosis_out_veh_chassis_err`、底盘消息中的 `throttle_fault`、`steer_fault`、`ebs_fault`、`epb_fault`、`gearbox_fault` | 对底盘故障字段进行聚合；任一故障为 `true` 时显示红色，并列出具体部件 | 字段存在，需要统一聚合 |
| 域控制器状态 | `/soft/master_heartbeat`、`/soft/master_heartbeat_output` | `heartbeat_status` | `heartbeat_status` 正常且持续收到消息时显示正常；超时显示断流 | 有心跳字段，但不能判断进程退出或模块故障 |
| 数据落盘状态 | 未发现明确状态 Topic；可辅助使用 `/software_error` | 无明确字段；候选为 `software_error.errors[]` | 只有明确出现硬盘掉载、写入失败或不可写错误时才显示故障；不能把“没有错误记录”当作当前可写 | 缺少硬盘和写入状态字段 |
| EBS 车重 | `/data_interface/chassis/vehicle_body`、`/pnc/control` | `vehicle_mass_kg`、`vehicle_mass` | 展示当前值；比较两个来源时使用差值和容许阈值判断准确性 | 有值，但缺少单位统一和准确性阈值 |
| EHPS 零位 | 未发现明确 Topic | 无 | 需要零位角度、目标零位、角度偏差和故障阈值 | 缺少字段 |

### 传感器状态详情要求

异常项点击后至少展示：

| 详情字段 | 来源 |
| --- | --- |
| 设备名称 | 前端业务映射 |
| 状态字段 | 诊断消息中的具体字段 |
| 当前字段值 | 最近一条消息 |
| 故障码 | 上游故障码字段；当前 OBU/PBOX 多数只有布尔标志 |
| 异常触发时间 | 消息时间戳或 `software_error.errors[].stamp_us` |
| 最近消息时间 | Lichtblick 接收时间 |
| 数据链路状态 | Topic 是否存在、最近是否断流、最近消息间隔 |
| 原始 Topic | 内部详情展示，主表默认隐藏 |

## 三、车辆参数状态

| 需求项 | Topic | 应取字段 | 字段使用方式 | 当前情况 |
| --- | --- | --- | --- | --- |
| 领航车车长 | `/hmi/vehicle_config` | `vehicle_length` | 展示为 `车长 xx m`；与标定/标准值比较，超差显示故障 | 字段存在，但缺少标准值和阈值 |
| 领航车车重 | `/hmi/vehicle_config` | `weight` | 展示为 `车重 xx t`；需要确认单位和校验来源 | 字段存在，但缺少准确性规则 |
| 跟随车车重 | `/hmi_interface_data` 或 `/psc/state_output` | `platoon_vehicles[].vehicle_mess`、`self_state.vehicle_weight` | 需要确认哪个字段代表跟随车车重，并确认单位；无效或为零时不能直接显示正常 | 有候选字段，但语义未确认 |
| 安全距离 | `/platoon/config`、`/psc/state_output`、`/pnc/safety_monitor` | `follow_distance`、`follow_distance_min`、`follow_distance_max`、`target_time_headway`、`current_distance`、`warning_distance`、`d_min`、`ttc` | 分别展示配置距离、实际距离、预警距离和 TTC；实际距离小于安全阈值时显示红色 | 有相关字段，但“安全距离”的正式定义需确认 |

当前样例中可以看到：

```text
/platoon/config.follow_distance = 80
/platoon/config.follow_distance_min = 10
/platoon/config.follow_distance_max = 100
/pnc/safety_monitor.current_distance
/pnc/safety_monitor.warning_distance
/pnc/safety_monitor.d_min
/pnc/safety_monitor.ttc
```

这些字段不能直接全部当作“安全距离”。需要业务确认：最终安全距离是固定配置值、动态计算值，还是由 `d_min`/`warning_distance` 表示。

## 四、系统节点状态

| 节点 | 主要 Topic | 应取字段或证据 | 正常/预警/故障判定 | 当前情况 |
| --- | --- | --- | --- | --- |
| Canbus | Canbus 输出 Topic、`/software_error` | 最近消息时间、消息间隔、`errors[].name`、`errors[].info`、`errors[].module_str`、`errors[].level` | 有消息且频率达标为正常；频率不达标为预警；断流或明确故障为红色 | 可判断消息健康，缺少进程状态 |
| Map | `/map_mark_info`、`/software_error` | 最近消息时间、频率、错误记录 | 同上 | 缺少未启动/进程退出字段 |
| Localization | `/localization/output`、`/software_error` | `errors[].info` 中的 `unreach timeout`、`freq out of range` | 频率异常黄色；断流或明确模块故障红色 | 软件错误中已有辅助证据 |
| NN | `/perception/nn/*`、`/software_error` | Topic 频率、延迟、`errors[].name/info/module_str` | 可区分频率异常和断流；无法仅凭输出确认进程是否存活 | 部分满足 |
| EM | `/perception/em/*`、`/software_error` | Topic 频率、延迟、模块错误记录 | 同上 | 部分满足 |
| PNC | `/pnc/planning`、`/pnc/control`、`/pnc/safety_*` | `error_code`、输出频率、延迟、`estop` 状态 | 有错误码或安全触发为红色；频率异常为黄色 | 有错误码，但缺少统一模块状态 |

`/software_error.errors[]` 当前已有：

```text
error
info
name
level
module_str
stamp_us
soc_id
```

其中 `info` 已出现以下可直接用于节点诊断的内容：

```text
Topic xxx unreach timeout
Topic xxx freq out of range
```

但这些属于错误记录，不等价于进程生命周期状态。要实现“未启动/挂掉/模块级故障码”，仍需要上游提供进程或模块状态 Topic。

## 五、系统资源状态

| 需求项 | Topic | 字段 | 使用方式 | 当前情况 |
| --- | --- | --- | --- | --- |
| CPU 使用率 | `/cpu_resmon` | `sys_master_cpu_usage` | `<90%` 绿色，`90%~98%` 黄色，`>98%` 红色；阈值需支持配置 | 字段存在，但样例值 `243.49`，需要确认是否为多核累计值 |
| 内存使用率 | `/cpu_resmon` | `sys_memory_usage` | 如果确认单位和总内存，可转换为百分比；否则只展示原始值 | 有原始值，缺少单位/总量 |
| IO 等待 | `/cpu_resmon` | `sys_io_wait` | IO 等待超过阈值时显示预警 | 有字段，缺少阈值 |
| 软件错误统计 | `/software_error` | `errors[]` | 按 `level`、`module_str`、`soc_id` 聚合展示 | 字段和错误记录均存在 |

## 六、功能状态和安全状态

| 需求项 | Topic | 应取字段 | 使用方式 | 当前情况 |
| --- | --- | --- | --- | --- |
| 组队状态 | `/psc/state_output` | `self_state.psm_state`、`platoon_size`、`vehicle_pos` | 需要先建立枚举映射，展示未组队、组队中、已组队、失败 | 字段存在，枚举语义待确认 |
| 组队失败原因 | `/psc/state_output`、`/pnc/planning` | 当前没有明确统一字段 | 需要失败原因或抑制码；没有原因时不能臆造 | 不满足 |
| 解队失败原因 | 未发现明确字段 | 无 | 需要解队结果、失败原因或抑制码 | 不满足 |
| 激活状态 | `/pnc/planning`、`/pnc/control`、`/psc/state_output` | `ipts_function_mode`、相关模式字段 | 需要映射已激活、未激活、激活失败、被抑制 | 部分满足 |
| 功能抑制码 | 未发现明确字段 | 无 | 需要抑制码、抑制原因和触发时间 | 不满足 |
| 编队静止/运行故障 | `/pnc/planning`、`/pnc/control` | `platooning_mode`、`error_code`、输出状态 | 需要结合当前模式判断故障是否发生 | 部分满足 |
| MRC 进入状态 | `/pnc/planning` | `estop.is_estop` | `true` 时红色显示进入紧急状态 | 部分满足，不能完全代表 MRC |
| MRC 触发原因 | `/pnc/planning` | `estop.reason` | 直接展示原因文本 | 有候选字段，但不是完整 MRC 协议 |
| MRC 诊断码 | `/pnc/safety_monitor` | `error_code`、`risk_level` | `risk_level` 或 `error_code` 非零时红色；需要错误码字典 | 字段存在，业务映射待确认 |
| 安全功能风险 | `/pnc/safety_monitor` | `risk_type`、`risk_level`、`error_code`、`ttc`、`current_distance`、`warning_distance`、`d_min` | 风险触发时红色渲染；详情展示风险类型、距离、TTC 和错误码 | 字段存在，但红色触发规则待确认 |

## 七、版本信息

| 需求项 | 当前 Topic/字段 | 使用方式 | 当前情况 |
| --- | --- | --- | --- |
| 总体软件版本 | `/app_version.data` | 直接展示完整字符串 | 字段存在 |
| 模块版本 | 各消息 `common_header.version` | 按模块展示版本，例如 Planning、NN、EM | 部分字段存在 |
| MCU 版本 | 未发现独立字段 | 需要单独展示 MCU 版本号 | 缺少字段 |
| SOC 版本 | 未发现可靠独立字段 | 需要单独展示 SOC 版本号 | 缺少字段 |
| AVCU 版本 | 未发现独立字段 | 需要单独展示 AVCU 版本号 | 缺少字段 |
| 代码分支 | `/app_version.data` 中可能包含字符串片段 | 需要结构化解析为 branch 字段 | 当前没有结构化字段 |

当前 `/app_version.data` 样例为：

```text
V1.3.2-26W22-RD_E1801_3732
```

该字符串可以原样展示，但不能可靠拆分为 MCU、SOC、AVCU 和代码分支。

## 八、当前明确缺失的字段

以下需求目前没有发现可以直接使用的明确字段：

1. 9V5R3L 正常/故障状态和故障码；
2. 数据落盘硬盘掉载状态；
3. 当前数据是否可写状态；
4. EHPS 零位角度、目标零位和偏差；
5. Canbus、Map、Localization、NN、EM、PNC 进程状态；
6. 统一模块级故障码；
7. 组队失败原因和抑制码；
8. 解队失败原因和抑制码；
9. 激活失败原因和功能抑制码；
10. 完整 MRC 进入原因和诊断码；
11. MCU、SOC、AVCU 独立版本号；
12. 结构化代码分支字段；
13. 领航车车长、车重的标准值和准确性阈值；
14. EBS 车重对比阈值；
15. 跟随车车重的明确来源、单位和有效性规则；
16. 安全距离的正式定义和动态计算规则。

## 九、现阶段可以直接实现的范围

无需新增上游字段即可优先实现：

- OBU、PBOX 和部分雷达/定位传感器状态；
- 域控心跳断流判断；
- CPU 数值展示，但阈值和单位需要确认；
- 软件错误列表、错误码、模块、等级、时间和错误描述；
- NN、EM、Localization 等 Topic 的频率/断流辅助判断；
- Planning、Control、Safety 的部分错误码和安全状态；
- 领航车长、车重和编队跟车距离原始值；
- `/app_version` 和模块 `common_header.version` 原始版本展示。

需要上游补充协议后才能完整实现：

- 9V5R3L、EHPS、数据落盘；
- 节点进程状态；
- 组队/解队/激活抑制码；
- 完整 MRC 诊断；
- MCU/SOC/AVCU 版本；
- 各类参数准确性校验。
