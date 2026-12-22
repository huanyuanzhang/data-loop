---
title: PNC 安全控制
sidebar_topic: /pnc/safety_control
order: 42
feature_id: pnc
source_paths:
  - packages/suite-base/src/messageConverters/pncConverters.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TopicMarkers.ts
  - packages/suite-web/public/autodrive-layouts.json
last_updated: 2026-09-15
---

# PNC 安全控制（`/pnc/safety_control`）

## 功能是什么

PNC 安全控制使用 `safety_msgs.msg.SafetyOutput` 描述安全控制模块当前的风险判断、控制动作和调试目标。3D 面板将一条消息转换成两个可以分别显隐的 namespace：

| namespace            | 图元                       | 用途                                                                         |
| -------------------- | -------------------------- | ---------------------------------------------------------------------------- |
| `safety`             | 文本（`TEXT_VIEW_FACING`） | 在自车原点附近显示风险、制动、转向、档位、调试距离和错误码等状态             |
| `aes_virtual_target` | 闭合线框（`LINE_STRIP`）   | 使用 `safety_control_debug.reserved_1` 至 `reserved_5` 计算 AES 虚拟目标矩形 |

这两个 namespace 都属于 `/pnc/safety_control` 的子项，互不依赖。只打开 `safety` 时可以看到状态文字，但看不到矩形；只打开 `aes_virtual_target` 时则只显示有效的虚拟目标框。

当前没有与该 topic 对应的独立截图；以下字段和显示规则以实际 converter 实现为准。

## 支持的 topic

converter 只处理下面三个完整 topic 名称，三者的消息 schema 都是 `safety_msgs.msg.SafetyOutput`：

| topic                       | 含义             | 状态文字颜色 | 文字前缀          |
| --------------------------- | ---------------- | ------------ | ----------------- |
| `/pnc/safety_control`       | 自车安全控制     | 橙红色       | `PNC`             |
| `/slave/pnc/safety_control` | 从板安全控制     | 橙红色       | `PNC`             |
| `/v2v/pnc/safety_control`   | V2V 他车安全控制 | 紫色         | `V2V[vehicle_id]` |

`/pnc/safety_monitor` 虽然也可能使用同一个消息 schema，但它不是这条 3D converter 的输入，不会按本文的 `safety` 和 `aes_virtual_target` 规则绘制。安全监控和安全控制需要按 topic 名称区分。

## 入口与默认显示

1. 打开 3D 面板，在左侧 **Topics** 中搜索 `safety_control`。
2. 展开 `/pnc/safety_control`、`/slave/pnc/safety_control` 或 `/v2v/pnc/safety_control`。
3. 按需要打开 `safety` 和 `aes_virtual_target`：
   - `safety`：查看状态文本。
   - `aes_virtual_target`：查看调试目标矩形。
4. 在右下角或左侧图例中展开对应 topic，可通过图例确认目标线框的颜色和 namespace。

自动驾驶默认布局会保留这三个 topic，但将它们的 `safety` 和 `aes_virtual_target` namespace 默认设为隐藏。这是为了避免录包打开后被大段调试文字和临时目标遮挡，并不表示消息没有发布。
![AEC](../../../images/pnc_safety_control_aes.png)

## 状态文本的字段与取值

### 自车和从板 topic

`/pnc/safety_control` 与 `/slave/pnc/safety_control` 的 `safety` 文本为四行，格式如下：

```text
PNC SafetyControl | risk:<风险类型>/<风险等级> | brake:<是否请求紧急制动> steer:<转向值>
decel:<减速度> gear:<档位> turn:<转向灯>
debug: obs_id:<目标障碍物 ID> dist:<当前距离> d_min:<最小距离> ttc:<碰撞时间>
error_code:<错误码> seq:<序列号>
```

字段具体显示规则：

| 消息字段                                  | 显示位置         | 取值和格式                                                                                                            |
| ----------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------- |
| `risk_type`                               | `risk:` 第一部分 | `0=NONE`、`1=COLLISION`、`2=OCCLUSION`、`3=OUT_OF_LANE`；未知数字显示为 `TYPE_<数字>`；如果消息本身是字符串则原样显示 |
| `risk_level`                              | `risk:` 第二部分 | `0=SAFE`、`1=LOW`、`2=MEDIUM`、`3=HIGH`；未知数字显示为 `LEVEL_<数字>`；字符串原样显示                                |
| `emergency_brake_required`                | `brake:`         | 布尔值，缺失时按 `false` 显示                                                                                         |
| `steering`                                | `steer:`         | 数字原值显示，缺失时按 `0` 显示                                                                                       |
| `decelerate`                              | `decel:`         | 数字原值显示，缺失时按 `0` 显示                                                                                       |
| `gear_position`                           | `gear:`          | `0=P`、`1=R`、`2=N`、`3=D`、`4=D`；未知数字显示为 `G_<数字>`                                                          |
| `turn_signal`                             | `turn:`          | `0=OFF`、`1=LEFT`、`2=RIGHT`；未知数字显示为 `TS_<数字>`                                                              |
| `safety_control_debug.target_obstacle_id` | `debug: obs_id:` | 目标障碍物 ID，缺失时按 `0` 显示                                                                                      |
| `safety_control_debug.current_distance`   | `debug: dist:`   | 按消息原值显示并保留 1 位小数，缺失时按 `0.0` 显示                                                                    |
| `safety_control_debug.d_min`              | `debug: d_min:`  | 按消息原值显示并保留 1 位小数，缺失时按 `0.0` 显示                                                                    |
| `safety_control_debug.ttc`                | `debug: ttc:`    | 按消息原值显示并保留 2 位小数，缺失时按 `0.00` 显示                                                                   |
| `error_code`                              | 最后一行         | 只接受字符串或数字；其他类型或缺失时按 `0` 显示                                                                       |
| `common_header.sequence_num`              | `seq:`           | 消息序列号，缺失时按 `0` 显示                                                                                         |

### V2V topic

`/v2v/pnc/safety_control` 的文字更精简，只显示风险和错误码：

```text
V2V[<vehicle_id>] Safety | risk:<风险类型>/<风险等级> | error_code:<错误码>
```

`vehicle_id` 从 `common_header.vehicle_id._bytes` 或 `common_header.vehicle_id.data` 转换为字符；两个字段都没有有效内容时显示为 `V2V[?]`。V2V 的文字颜色是紫色，用于和自车/从板的橙红色状态区分。

## AES 虚拟目标矩形如何计算



只有 `safety_control_debug` 中的五个保留字段全部是有限数字，并且长度、宽度大于 0 时，才会生成 `aes_virtual_target` 线框。

| 字段         | 几何含义                       |
| ------------ | ------------------------------ |
| `reserved_1` | 矩形中心的 `x`                 |
| `reserved_2` | 矩形中心的 `y`                 |
| `reserved_3` | 矩形长度 `length`              |
| `reserved_4` | 矩形宽度 `width`               |
| `reserved_5` | 矩形朝向 `heading`，单位为弧度 |

计算步骤如下：

1. 以 `(reserved_1, reserved_2)` 作为矩形中心。
2. 在局部坐标中构造四个角点：`(length / 2, width / 2)`、`(length / 2, -width / 2)`、`(-length / 2, -width / 2)`、`(-length / 2, width / 2)`。
3. 使用 `reserved_5` 对四个角点旋转，再平移到矩形中心：

   ```text
   x' = center_x + local_x * cos(heading) - local_y * sin(heading)
   y' = center_y + local_x * sin(heading) + local_y * cos(heading)
   ```

4. 将四个点以闭合线框绘制，`z=0.1`，线宽为 `0.1`，颜色为青色。

因此，下面这些情况不会生成矩形框：

- `reserved_1` 至 `reserved_5` 任一字段缺失、不是数字或为 `NaN`/无穷大；
- `reserved_3`（长度）小于等于 0；
- `reserved_4`（宽度）小于等于 0；
- 消息中没有 `safety_control_debug`。

示例：

```json
{
  "safety_control_debug": {
    "target_obstacle_id": 42,
    "current_distance": 12.3,
    "d_min": 8.0,
    "ttc": 2.1,
    "reserved_1": 10.0,
    "reserved_2": 3.0,
    "reserved_3": 4.0,
    "reserved_4": 2.0,
    "reserved_5": 1.57
  }
}
```

这个示例会在车辆坐标系中，以 `(10, 3)` 为中心生成一个长 `4`、宽 `2`、朝向约 `90°` 的矩形。

## 图例与颜色

- `aes_virtual_target` 的图例名称是 **AES 虚拟目标**，图例形状为线，颜色为青色（约 `#1AE6FF`）。它表示由 `reserved_1` 至 `reserved_5` 计算出的矩形框，不表示原始消息中存在一个名为 `AES` 的独立 topic。
- `safety` 是文本状态 marker，颜色随 topic 变化：自车和从板为橙红色，V2V 为紫色。
- 图例中的 `AES 虚拟目标` 与 `/perception/em/safety_aeb_targets` 是两套不同的目标：前者来自 PNC 消息的调试字段，后者来自 EM 障碍物关联结果。
- 当前 topic 图例匹配规则覆盖 `/pnc/safety_control` 和 `/v2v/pnc/safety_control`；从板 topic 使用相同的 converter 和几何规则，但如果图例没有显示专门的 `AES 虚拟目标` 条目，应以左侧 namespace `aes_virtual_target` 为准。

## 为什么看不到

| 现象                                  | 原因和处理方式                                                                                                                                                               |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 左侧有 topic，但场景没有任何内容      | topic 本身或两个子 namespace 仍是隐藏状态；分别打开 `safety` 和 `aes_virtual_target`。                                                                                       |
| 能看到文字，看不到矩形                | `aes_virtual_target` 未打开，或 `safety_control_debug` 的五个 `reserved_*` 字段无效、长度/宽度不大于 0。                                                                     |
| 能看到矩形，看不到文字                | `safety` namespace 未打开。矩形和文字是两个独立 marker。                                                                                                                     |
| topic 存在，但完全没有 converter 输出 | 只有三个精确 topic 名称会进入该 converter；请确认不是 `/pnc/safety_monitor` 或其他同 schema topic。                                                                          |
| 矩形位置或朝向不符合预期              | 检查 `reserved_1`/`reserved_2` 的中心坐标、`reserved_5` 是否使用弧度，以及当前 3D 面板是否显示在车辆坐标系下。                                                               |
| 数值都显示为 0                        | converter 对缺失字段使用 0 作为回退值；另外部分录包中的安全控制原始字段本身就可能长期为 0。                                                                                  |
| V2V 前缀显示 `V2V[?]`                 | `common_header.vehicle_id` 没有可解码的 `_bytes` 或 `data` 数组。                                                                                                            |
| 把安全控制和 AEB 目标混在一起         | `/pnc/safety_control` 的矩形来自 `safety_control_debug`；AEB 目标来自 `/perception/em/safety_related_obstacles` 与 `/perception/em/obstacles` 的关联，入口和图例应分别检查。 |

## 技术备注

- 每次消息转换都会先发布 `DELETEALL`，再发布当前帧的 `safety` 文本和（如果有效）`aes_virtual_target` 线框，避免上一帧目标残留。
- 文本 marker 位于消息 header 归一化后的车辆坐标系原点；虚拟目标点使用同一个 header，并固定在 `z=0.1`。
- 消息时间使用事件的有效时间；坐标 frame 使用 `normalizeVehicleFrameId` 归一化后写入 marker header。
- 这篇文档描述的是 3D topic converter。右侧的 `Safety Control` 信息覆盖层属于另一条 2D overlay 渲染链路，字段更丰富时不代表 `/pnc/safety_control` 的 3D namespace 也会同步增加字段。
