---
title: 动态图表面板
feature_id: dynamic-charts
order: 4
source_paths:
  - packages/suite-base/src/panels/DynamicCharts/
ai:
  capabilities:
    - panel.create
    - panel.settings.set
    - topic.schema
---

# 动态图表面板

![DynamicCharts 多图布局示例](../../images/dynamic-charts.png)

## 功能是什么

通用动态图表（DynamicCharts）面板：把消息路径指向的 chart 数组渲染成多张图表，图的内容（标题、曲线、多边形区域、坐标轴选项）由消息自己描述，面板**自动生成**，不需要人工逐条配置曲线。常用于 PNC 规划/控制调试。

![原始消息树中查看 PNC 图表数据](../../images/raw-messages.png)

## PNC 消息结构示例

PNC 的完整消息类型是 `planning_msgs.msg.Planning`。动态图表不直接读取整条消息，而是读取其中的 `debug.charts[]`，所以面板配置使用：

```text
topicPath = /pnc/planning.debug.charts
```

下面是一条消息的关键字段示例。数值用于说明结构，`...` 表示同一录制中省略的大量轨迹点；真正接入时字段名和层级保持不变：

```json
{
  "header": {
    "stamp": { "sec": 1723895480, "nanosec": 100000000 }
  },
  "total_path_length": 80.0,
  "total_path_time": 10.0,
  "trajectory_point": [
    { "path_point": { "x": 0.0, "y": 0.0 }, "v": 5.2, "a": 0.1 },
    { "path_point": { "x": 1.0, "y": 0.02 }, "v": 5.3, "a": 0.1 }
  ],
  "target_speed": 23.61,
  "lane_id": 63,
  "target_lane_id": 9999,
  "scenario_type": 1,
  "stage_type": 3,
  "debug": {
    "charts": [
      {
        "title": "Planning S-T Graph",
        "options": {
          "legend_display": false,
          "x": { "min": -2.0, "max": 10.0, "label_string": "t (second)" },
          "y": { "min": -10.0, "max": 220.0, "label_string": "s (meter)" }
        },
        "lines": [
          {
            "label": "speed_profile",
            "line_type": 0,
            "color": { "r": 255, "g": 255, "b": 255, "a": 0.5 },
            "point": [
              { "x": 0.0, "y": 0.0 },
              { "x": 1.0, "y": 5.2 },
              { "x": 2.0, "y": 10.8 }
            ]
          }
        ],
        "polygons": [
          {
            "label": "obstacle_01_ST_BOUNDARY",
            "color": { "r": 255, "g": 0, "b": 0, "a": 0.8 },
            "point": [
              { "x": 1.5, "y": 18.0 },
              { "x": 2.5, "y": 25.0 },
              { "x": 3.5, "y": 31.0 }
            ]
          }
        ]
      }
    ],
    "double_variables": [],
    "string_variables": []
  }
}
```

字段和图表的对应关系：

| 字段 | 作用 |
|---|---|
| `Planning.debug.charts[]` | PNC 输出的图表数组；DynamicCharts 按数组元素生成子图 |
| `charts[].title` | 子图标题，例如 `Planning S-T Graph` |
| `charts[].lines[]` | 折线数据；每条线由 `label`、`point[]`、`color`、`line_type` 描述 |
| `charts[].polygons[]` | 障碍物边界、可行驶区域等多边形覆盖层 |
| `charts[].options.x/y` | 坐标轴范围和轴名称 |
| `point[].x/y` | 一个采样点的横纵坐标 |

这套 `Chart / Line / Polygon / Options` 结构参考 Dreamview PnC Monitor 的 Customizable Graphs 设计；Apollo 的规划模块会生成 `Planning S-T Graph`、速度规划等图表，并把线和 polygon 写入 planning debug 数据。可参阅 [Apollo Dreamview PnC Monitor 说明](https://github.com/ApolloAuto/apollo/blob/master/docs/13_Apollo%20Tool/%E5%8F%AF%E8%A7%86%E5%8C%96%E4%BA%A4%E4%BA%92%E5%B7%A5%E5%85%B7Dremview/dreamview_usage_table.md#pnc-monitor)。

## 入口与按钮位置

1. 添加面板 → 搜索 **DynamicCharts**（或动态图表）。
2. 面板设置（齿轮图标）中填 **topicPath**：一个"消息字段路径"，指向消息里的 chart 数组（例如某 PNC debug 消息的 `.charts` 字段）。
3. 布局默认排布：普通模式单列、全屏模式三列；单图最小高度 300px。

## 展示逻辑与"为什么看不到"排查

1. **面板一片空白**：`topicPath` 未填或路径写错——路径必须精确指向数组字段，可用路径自动补全确认；也可先用原始消息面板核对该字段是否存在。
2. **topicPath 正确但仍无图**：该字段当前帧不是数组或为空数组；不同数据源/不同时刻的消息结构可能不同，拖动时间轴换一段数据验证。
3. **只出来部分图**：图表数量由数组内容决定，上游只发了 2 项就只有 2 张图，属正常。
4. **看不到区域（polygon）信息**：确认上游 chart 描述里带 polygons；面板默认支持 polygon 覆盖层（如 s-t 图的 `regular_boundary`），无需额外开关。
5. **图挤在一起**：切换到全屏（面板 ⋮ 菜单 → 最大化）自动变三列。

## 技术备注

- 配置核心字段为 `topicPath`，不绑死 topic 名，任何模块的消息只要带 chart 数组都可以画。
- chart 语义对齐 Dreamview Plus 的 `CustomChart`：`title / lines / polygons / options`。
- 数据契约与 preset 布局引用见 `packages/suite-web/public/autodrive-layouts.json`。
- 功能文档：`docs/features/dynamic-charts/`
