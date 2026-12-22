---
title: PNC 参考线
sidebar_topic: /pnc/ref_lines
order: 44
feature_id: pnc
source_paths:
  - packages/suite-base/src/messageConverters/pncConverters.ts
  - packages/suite-base/src/messageConverters/colors.ts
last_updated: 2026-09-14
---

# PNC 参考线（/pnc/ref_lines）

保持 `ego_model`，只打开 `/pnc/ref_lines`。展开 `current_lane`、`other_lane`、`refline_turn` 和图例小三角，分别核对主参考线、候选参考线和转向箭头。

![PNC 参考线 3D 截图站位](../../../images/pnc_ref_line.png)

![refline_turn 转向球和 5 米箭头示意](../../../images/pnc-ref-lines-turn-arrow.svg)

## 数据组成与渲染规则

`pncRefLinesConverter` 将 `planning_msgs.msg.ReferenceLines` 拆为 `current_lane`、`other_lane` 和 `refline_turn`。它表达车道参考几何，不等同于 `/pnc/planning` 的执行轨迹；各 namespace 可以独立显隐。

### 参考线本体

| 输入字段                                         | 条件       | namespace / 图元              | 样式                                                              |
| ------------------------------------------------ | ---------- | ----------------------------- | ----------------------------------------------------------------- |
| `reference_lines[0].reference_points[]`          | 点数 `> 1` | `current_lane` / `LINE_STRIP` | `REF_LINE_CURRENT_COLOR` 暖红色，宽 `0.25`                        |
| `reference_lines[i].reference_points[]`，`i > 0` | 点数 `> 1` | `other_lane` / `LINE_STRIP`   | `REF_LINE_OTHER_COLOR` 暖棕色，宽 `0.18`；ID 从 `otherIdx=0` 递增 |

参考线点只读取 `x/y`，每个点的 `z` 固定为 `0`。第 0 条即使点列无效，也不会把后续参考线改成 `current_lane`；后续有效线仍按其原始索引进入 `other_lane`。

### `refline_turn` 的球和箭头

对每一条参考线，converter 读取：

```text
line.turn_signal
line.turn_point.{x,y}
line.turn_theta
```

当 `turn_signal != 0` 且 `turn_point.x/y` 都是有限数时，输出两个 marker：

1. **转向点球**：`SPHERE`，中心为 `turn_point`，`z=0`，尺寸为 `2 × 2 × 2`，颜色为 `REF_LINE_TURN_COLOR = (1, 0.65, 0, 1)`。
2. **转向箭头**：`ARROW`，起点为球心，长度固定 `5m`，颜色同为橙色，shaft diameter 为 `0.5`，head diameter 为 `0.9`，head length 为 `1.2`。

箭头方向不是沿参考线本身，而是由 `turn_theta` 旋转 ±90° 得到：

```ts
const arrowHeading =
  turnSignal === 1
    ? turnTheta + Math.PI / 2 // 左转
    : turnTheta - Math.PI / 2; // 右转或其他非零值

arrowEnd = turnPoint + 5 * [cos(arrowHeading), sin(arrowHeading)];
```

示意图中的橙色球是 `turn_point`，从球心伸出的橙色线段和三角箭头就是 3D 中实际的 `refline_turn` 图元。球和箭头使用不同 marker ID：第 `i` 条参考线使用 `1000 + i * 2` 和 `1001 + i * 2`。

### 什么时候不会画

- `turn_signal === 0`：不画转向球和箭头。
- `turn_point` 缺失，或 `turn_point.x/y` 不是有限数：不画转向球和箭头。
- 参考线点数不超过 1：不画该参考线的 `current_lane`/`other_lane`，但如果它自己的转向字段有效，`refline_turn` 仍可单独生成。
- `turn_theta` 缺失时当前代码回退为 `0`，所以只要 `turn_point` 有效仍可能画出默认方向箭头；它不会因为缺少 `turn_theta` 自动隐藏。
- topic 或 namespace 被隐藏、消息没有进入当前播放时间，或 `vehicle` 到当前显示坐标系的 TF 不可用时，数据可能存在但画布不可见。

## 看不到时排查

检查参考线消息和对应 namespace 是否存在；要看箭头需打开 `refline_turn`，要看线需打开 `current_lane`/`other_lane`。再确认 `turn_signal`、`turn_point.x/y`、点列和 frame 有效，并区分参考线为空、转向字段无效和规划轨迹为空三种情况。
