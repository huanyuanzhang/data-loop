# 3D Info Overlay 左右版本对比记录

> 来源截图：`/home/bai/Downloads/3121.jpg`
> 左图：旧版独立窗口覆盖层
> 右图：Lichtblick Web 端 3D Panel 覆盖层

## 整体布局

- **左图**：独立窗口，5 列文字直接覆盖在 3D 画面上
- **右图**：Lichtblick Web 页面（顶部有 Drive/Perception/PNC tab 和 `ws://localhost:8765` 地址），文字分 Chassis / Planning / Control 三栏，底部 Safety 信息单独列出

## 逐字段差异

### Localization / Chassis

| 字段 | 左图 | 右图 |
|---|---|---|
| timestamp | `2026-06-22_17:13:38.59` (pub delay: 3ms) | `2026-06-22_17:13:38.159` (pub delay: **949944577ms**) |
| lane_id | `22297` | `22297` |
| lon / lat | `119.944084, 31.019864` | `119.944085, 31.019866` |
| local | `(5.78, 41.27, 0.69)` | `(6.80, 41.44, 0.66)` |
| UTM | `(2.74, 48.54, 0.73)` | `(2.92, 48.77, 0.71)` |
| prediction error_code | `0` | `5001` |
| v / a | `2.68 m/s (10 km/h), 0.33 m/s2` | `2.72 m/s (10 km/h), 0.35 m/s2` |
| hnp status | `1` | `1` |
| PSM timestamp | `1970-01-01_08:00:00.00` | `--` |

### Planning

| 字段 | 左图 | 右图 |
|---|---|---|
| timestamp | `17:13:38.84` (pub delay: 1ms) | `17:13:38.084` (pub delay: **949944581ms**) |
| epb_request | `FALSE` | `INVALID, HORN: NONE` |
| target_speed / limit_speed | `0.00 (0km/h) limit_speed: 15 km/h` | 相同 |
| is_estop | 无 | `true, reason: emergency stop` |
| Version | `planning_package..5d20f80d` | 相同 |
| error_code | `EmLanesDelay RoutingLost ReferenceLineEmpty` | `EmLanesDelay \| RoutingLost \| ReferenceLineEmpty`（竖线分隔） |

### Control

| 字段 | 左图 | 右图 |
|---|---|---|
| timestamp | `17:13:38.74` (pub delay: 0ms) | `17:13:38.154` (pub delay: **949944581ms**) |
| wheel_torque_actual | `4155.00 N·m` | `4160.00 N·m` |
| yawrate | `-14.47` | `-14.58` |
| steering | `-178.66` | 相同 |
| steering_actual | `-630.95` | `-10.88` |
| 额外字段 | 无 | `solver_status: 0`、`sequence_number: 1234`、`Version:` |

### Sensor / Emlane

| 字段 | 左图 | 右图 |
|---|---|---|
| Sensorparam DelayTime | `1782119618.062099s` | `--` |
| Emlane quality | `1` | `1` |

### Safety Control / Safety Monitor

| 字段 | 左图 | 右图 |
|---|---|---|
| 布局 | 两段红色文字，无标题 | 明确标出 `Safety Control` / `Safety Monitor` 两列 |
| sequence number | `238`（Control）/ `239`（Monitor） | `238` / `239` |
| Safety Control error_code | `0.00` | `9999.00` |
| Safety Control obs id | `0.00` | `9999.00` |
| obs distance / d_min | `0.00` | `0.00` |

## 关键发现

1. **右图 pub delay 异常巨大**（约 949944577ms / 949944581ms），左图 pub delay 正常（0~3ms）。这是左右差异中最显著的一点。
2. **右图 prediction error_code = 5001**，左图为 0。
3. **Control 列字段差异**：右图多了 `solver_status`、`sequence_number`、`Version`。
4. **steering_actual 差异大**：左图 `-630.95`，右图 `-10.88`。
5. **Safety Control 中 error_code / obs id**：左图为 0.00，右图为 9999.00。
6. **Planning 列**：右图多了 `is_estop: true, reason: emergency stop`。
7. **时间戳不一致**：左右 timestamp 毫秒位不同（例如 `.59` vs `.159`），说明截取自不同帧或存在时钟/延迟计算差异。
