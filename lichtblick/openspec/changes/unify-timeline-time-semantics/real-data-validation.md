# 真实数据验收记录

- 2026-08-31：初始记录。当时 checkout 内无数据，2.3 / 4.2 未验证（历史内容见 git）。
- 2026-09-01：`dump/pnc/` 就位（`pnc_E2521_2287_pavaro_record_20260825154233_20260825154433.ebag` 导出，2 分钟、38 个 topic、95576 条消息，每条一个 JSON，含 bag logTime 作为 `time`），完成下述分析。**2.3 已完成**；4.2 完成可脚本化的结构部分，视觉对照仍待运行应用。

## 方法

`real-data-analysis.ts`（本目录，随文件保留可复跑）：逐条读取导出 JSON，以与 `DeserializingIterableSource` 完全一致的参数调用 `computeMessageTimeInfo`（`clockSource: "file"`、`comparisonTime: receiveTime`），汇总各 topic 的发布间隔、质量计数、`receiveTime - eventTime` 差值、乱序计数与抑制命中数。注意：导出文件编号**不是严格时间序**，所有间隔/乱序统计均先按 receiveTime 排序后计算。planning 决策身份序列用独立脚本统计。

## 2.3 分布结论（任务已完成）

### 阈值校准核对

| 阈值 | 现值 | 实测依据 | 结论 |
| --- | --- | --- | --- |
| copmm 周期（low-rate） | 1s × 2 = 2s stale | `/platoon/copmm` P50 1000.1ms / max 1004ms；v2v 同 | ✅ 确认 ~1s 周期，2s 窗口合理 |
| PSC 分类 | realtime 1s → **本次改为 low-rate 2s** | `/psc/state_output`：~3.3ms 簇 + 1Hz 节拍，P95 间隔 1000.6ms，max 1002ms，无 >5s 空洞 | ⚠️ 贴 1s 边界会闪烁，已按数据校准归类 |
| future 容忍 | 500ms | 除 v2v planning（数据 bug，见下）外最大正偏差为 0 | ✅ 余量充足 |
| stale 容忍 | 5s | 全部 95576 条最大滞后 302ms（`/perception/em/inner/obstacles`） | ✅ 余量 16×；**抑制门在全量数据上命中 0 条**（健康数据无误杀） |
| V2V 晚到 0.6–1.25s（README 10.3 假设） | — | 本录制中全部 v2v topic 的 stamp 滞后仅 **27–68ms**（P95 ≤63.5ms，max 68ms） | ❌ 该假设在本段录制未复现，README 已按实测修订 |

### 质量判定表现（真实数据对实现本身的验证）

- 全量 95576 条：`valid` 75.9%、missing/malformed 24.1%（`vehicle_data_flag`、`v2v/ins_offset_data`、`v2v/diagnosis_output`、v2v safety 等无业务时间字段的消息）、`future` 1.2%、`stale` 0%、zero 0%。
- **`/v2v/pnc/planning` 全部 1190 条为 `future`**：生产端把毫秒值写进了 `common_header.timestamp_sec`（如 `1787643752986.8845`，约合 58543 年）。质量门按设计将其拦截：不推进时钟、TF 回退 `receiveTime`、不显示抑制（仅 stale 抑制）。这是质量判定对真实脏数据生效的直接证据；属上游产出 bug，建议反馈数据生产侧。
- `/platoon/copmm` 与 `/psc/state_output` 的 `common_header.timestamp_sec = 0` → `malformed` 回退播放轴。copmm 消息的**顶层 `stamp`**（纳秒，与 logTime 差 ~1ms）可作为注册表 override 的候选来源，现回退行为与真实时间仅差 ~1ms，暂不登记，留作后续优化。
- 乱序诊断：`/localization/output` 在 0ns 容忍下 11992 条中 1058 条（8.8%）有效 eventTime 出现微小回退，`/pnc/control` 529 条等——`EventTimeStatsTracker` 的 `outOfOrderCount` 在真实数据上会持续工作；本记录未统计回退幅度。
- `/app_version`、`/platoon/config`、`/hmi/vehicle_config` 各 120 条 1Hz，命中 event/static 豁免，与分类设计一致。

## 传感器消息验证（2026-09-01，radar/lidar/image 三条真实消息）

用户另提供三条不同录制（约 8 天前）的传感器消息：`dump/radar.json`（front_radar，32 目标）、`dump/lidar.json`（front_long_lidar，PointCloud2）、`dump/image.json`（front_long_camera）。三者均无 `common_header`，业务时间在 `header.stamp`，且形状为 ROS2 `builtin_interfaces/Time` 的 **`{sec, nanosec}`**（此前只验证过 pnc 主题的 `nsec` 形状或 `timestamp_sec` 路径）。

**发现并修复了一个真 bug**：`readTime()` / `normalizeTime()` 只认 `nsec`，导致这三类传感器的业务时间在播放器侧全判 `malformed`（回退播放轴），渲染侧亚秒精度静默丢失。修复后（任务 3.11）三条消息实测：

- stamp+50ms / +300ms（感知管线典型延迟）→ `valid`，TF 使用业务时间；
- stamp+6s（晚到）→ `stale`，联动 3D 显示抑制；
- `normalizeTime` 保留纳秒精度；`normalizeMessageTimestampsInPlace` 在无 `timestamp_sec` 时为顶层 stamp 补写 `nsec` 字段并保留 `nanosec`（最小改动，下游直读可用），不覆写原值。

radar 的顶层 `measurement_time`（ns）与 `header.timestamp_p` 与 stamp 差在 ~100µs 量级，无需另入注册表。

**修复对 pnc 数据集的回放验证（全量重跑）**：扫描确认 v2v 全系 topic 与 `/perception/nn/tan` 的 `header.stamp` 同为 `{sec, nanosec}` 形状。重跑 95576 条后唯一行为变化是 `/v2v/ins_offset_data`（无 `timestamp_sec`、取时落到 `header.stamp`）从 100% malformed 变为 100% valid（滞后 P50 22.5ms / P95 28.2ms / max 49ms），其业务时间自此可用于 TF；其余 topic 质量分布逐项不变（`timestamp_sec=0` 的 topic 在提取链第一候选即返回 malformed，不触及 stamp；`nn/tan` 走 `timestamp_sec` 路径），全局抑制仍为 0 条。

## 4.2 planning fence 结构验证（可脚本化部分完成）

对 `/pnc/planning` 全部 1175 条（时间序）统计：

- **每条消息都含 `obstalce_decision`**（1–11 个并发，78 个不同 id，多数含固定 fence id `99990`），"有决策→无决策→超时 300ms" 序列在本段录制中不存在；
- 决策身份集合变化 307 次（新增 263 / 移除 260）——**稳定 id 覆盖 + 精确 DELETE 路径被真实数据大量覆盖**，对象持续增减时新策略按预期逐 id 精确清理，无全帧 DELETEALL；
- `/v2v/pnc/planning` 全程无 decision，converter 输出为空 MarkerArray，不受策略改造影响。

**未完成部分**：真实回放的画面对照（改造前 vs 改造后）需运行应用加载 ebag 观察验证；因"决策清零"与 lifetime 到期场景在本段数据中不存在，Marker lifetime 自行过期的视觉效果无法用本数据确认。该部分留待人工回放或后续含 decision 空窗的录制。
