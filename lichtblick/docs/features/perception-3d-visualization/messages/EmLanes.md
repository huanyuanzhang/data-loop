# EmLanes

> 来源: `perception_em_msgs.msg.EmLanes`
> Proto: `proto/interface_msgs/perception_em_msgs/proto/EmLanes.proto`, `LaneMark.proto`

## Proto 字段完整定义

```
EmLanes
├── header, common_header, localize_state, error_code
├── lane_mark: LaneMark[]
│   ├── type: sfixed32              # LaneMarkingType (LaneMarkingType.proto)
│   ├── color: uint32               # ColorType 枚举
│   ├── quality: uint32
│   ├── quality_status: uint32
│   ├── id: sfixed32                # 车道线 ID
│   ├── position: int32             # RelativeLanePosition 枚举
│   ├── source_type: uint32         # DataSourceType (0=感知,1=HDMap,2=融合,3=其他)
│   ├── curve_vehicle_coord: CubicCurve { c0,c1,c2,c3,start,end }
│   ├── pts_vehicle_coord: Point3D[]  # 车身坐标系下的点集
│   └── linetype_sections: LaneMarkingTypeSection[]
├── lane_info: LaneInfo[]
│   ├── lane_id: sfixed32
│   ├── leftline_id, rightline_id: sfixed32
│   ├── curve_center: CubicCurve
│   ├── pts_center: Point3D[]
│   ├── lane_type: sfixed32
│   ├── lane_order: uint8                 # 从右向左的车道顺序
│   ├── width: double
│   ├── max_speed_limit, min_speed_limit: double
│   ├── hdmap_lane_data: HdmapLaneUnit[]
│   ├── roadmark_id: sfixed32
│   ├── roadmark_type: sfixed32
│   ├── mark_center: Point2D
│   └── is_lane_ending: bool
├── left_road_boudary: RoadBoundaryPoint[]
└── right_road_boudary: RoadBoundaryPoint[]
```

## 枚举对照

### LaneMarkingType (LaneMarkingType.proto)

| 值    | 名称                                | 中文     |
| ----- | ----------------------------------- | -------- |
| 0     | LBR_MARKING_NONE                    | 无       |
| 1     | LBR_MARKING_SINGLE_DASHED_LINE      | 单虚线   |
| 2     | LBR_MARKING_DOUBLE_SOLID_LINE       | 双实线   |
| 3     | LBR_MARKING_SINGLE_SOLID_LINE       | 单实线   |
| 4     | LBR_MARKING_RIGHT_SOLID_LEFT_DASHED | 右实左虚 |
| 5     | LBR_MARKING_LEFT_SOLID_RIGHT_DASHED | 左实右虚 |
| 9     | LBR_MARKING_DOUBLE_DASHED_LINE      | 双虚线   |
| 10    | LBR_MARKING_CURB                    | 路沿     |
| 11    | LBR_MARKING_GUARDRAIL               | 护栏     |
| -9999 | LBR_MARKING_UNKNOWN                 | 未知     |

### LaneMark.ColorType

| 值  | 名称         | 中文 |
| --- | ------------ | ---- |
| 0   | COLOR_NONE   | 无   |
| 1   | COLOR_YELLOW | 黄色 |
| 2   | COLOR_WHITE  | 白色 |
| 3   | COLOR_BLUE   | 蓝色 |
| 4   | COLOR_ORANGE | 橙色 |

### LaneMark.RelativeLanePosition

| 值  | 名称             | 中文     |
| --- | ---------------- | -------- |
| 0   | POSITION_UNKNOWN | 未知     |
| 1   | EGO_LEFT         | 自车左侧 |
| -1  | EGO_RIGHT        | 自车右侧 |
| 2   | ADJACENT_LEFT    | 邻左     |
| -2  | ADJACENT_RIGHT   | 邻右     |
| 5   | CURB_LEFT        | 路沿左   |
| -5  | CURB_RIGHT       | 路沿右   |

## 展示策略

> 展示风格完全对齐 RViz `/debug_tool/viz/em_lanes`，参考 [../visualconfig/lane-path-visualization.md](../visualconfig/lane-path-visualization.md)

### 几何层

| 元素           | 字段                          | 渲染方式                    | 颜色         | 透明度层次 |
| -------------- | ----------------------------- | --------------------------- | ------------ | ---------- |
| **其他车道线** | lane_mark.pts_vehicle_coord[] / curve_vehicle_coord | LINE_STRIP；普通 `type=1` 输出 dash | 白色 (1,1,1) | 0.5 中间层 |
| **紧急车道线** | `lane_type=3` 对应的 `leftline_id/rightline_id` | `emergency_lane` namespace 下的实线 | 白色 (1,1,1) | 0.75 强调层 |
| **车道中心线** | lane_info.pts_center[] / curve_center | LINE_STRIP 实线 (thickness 0.15) | 红色 (1,0,0) | 0.2 低透明层 |
| **道路左边界** | left_road_boudary[]           | LINE_STRIP (thickness 0.15) | 红色 (1,0,0) | 0.8 强调层 |
| **道路右边界** | right_road_boudary[]          | LINE_STRIP (thickness 0.15) | 蓝色 (0,0,1) | 0.8 强调层 |
| **Stop line** | lane_info.roadmark_* + mark_center + pts_center/curve_center | CUBE，沿中心线投影放置 | 白色 (1,1,1) | 1.0 最清晰层 |

### Label 层

Lane ID 标签沿线多个分布，格式 "lane_id(lane_order)"，与 RViz `/debug_tool/viz/em_lanes` 的 `ShowLaneID()` 一致：

```
0(1)  ← 起点（lane_order=1）
0(1)  ← 近车位置
0(1)  ← 中间位置
0(1)  ← 终点
```

- 字体: 12px, `billboard + scale_invariant`
- 颜色: 青色 (0,1,1,0.6) 中间层
- 位置: 沿线每隔约 50m 一个（起点、近处、中远处、终点）

Stop line 标签单独输出 `stop_line_info`：

- 文本: `STOP_LINE`
- 类型: `TEXT_VIEW_FACING`
- 颜色: 白色 (1,1,1,0.4)
- 默认在 layout 中隐藏

### 隐藏 Anchor 层

`emLanesConverter` 还会额外输出两个默认隐藏的中间 namespace：

- `traffic_light_anchor`
- `toll_gate_anchor`

用途：

- 不直接承担业务显示
- 主要用于在 `MarkerArray` 中保留 stop line 关联元数据，便于调试和兼容旧链路
- 当前 `TrafficControlAnchors.ts` 已改为直接读取原始 `/perception/em/lanes`，状态层不再依赖这些隐藏 marker 作为唯一锚点来源

### 设计决策表

| 决策项           | 选择                          | 理由                                                                            |
| ---------------- | ----------------------------- | ------------------------------------------------------------------------------- |
| 道路左边界颜色   | 红色 (1,0,0,0.8)              | 高透明度强调边界，红色醒目                                                      |
| 道路右边界颜色   | 蓝色 (0,0,1,0.8)              | 与左边界颜色区分，快速识别方向                                                  |
| 车道中心线样式   | 红色低透明度实线 (alpha=0.2)   | 对齐 RViz `/debug_tool/viz/em_lanes` 的中心线表达                               |
| 其他车道线透明度 | 0.5 中等                      | 背景参考，可见但不突出                                                          |
| 紧急车道线样式   | `emergency_lane` 白色实线，alpha=0.75 | 从 `lane_info.lane_type=3` 的左右线 ID 推导，复刻 RViz 的紧急车道高亮                  |
| 虚线传递方式     | `LINE_STRIP.scale.y/z`        | 复用标准 marker 字段承载 dashLength / gapLength，不破坏现有 Marker 管线         |
| Lane ID 标签颜色 | 青色 (0,1,1,0.6)              | 区别于道路线颜色，突出标识                                                      |
| Label 分布       | 沿线 4 点                     | 确保任意视角下可见至少一个标签                                                  |
| 线宽             | 0.15m                         | 与 RViz 一致，视觉统一                                                          |
| 车道线深度策略   | overlay 渲染，关闭 depth test | EmLanes 车道线贴地显示，远距离真实深度测试会与地面/栅格抢深度，导致部分线段消失 |
| Stop line 来源   | `lane_info.roadmark_*`        | stop line 几何字段正式定义在 `LaneInfo`，和 lane center 同源维护最直接          |
| Stop line 放置   | `mark_center` 投影到 lane center | 先重建 center line，再投影并取切线朝向，避免直接复用无 roadmark 语义的 reference points |

### 已实现

- [x] 其他车道线渲染 (白色半透明)
- [x] 车道中心线渲染 (红色低透明度实线)
- [x] 紧急车道线渲染 (`emergency_lane` 白色实线)
- [x] 道路左边界渲染 (红色)
- [x] 道路右边界渲染 (蓝色)
- [x] Lane ID Label 沿中心线按距离分布 (青色，格式 "lane_id(lane_order)")
- [x] Stop line 渲染 (`stop_line`)
- [x] Stop line 标签 (`stop_line_info`)
- [x] 隐藏 traffic control anchors (`traffic_light_anchor` / `toll_gate_anchor`)

### 待增强

- [ ] 车道区域半透明面 (lane_info.width)
- [ ] 限速标注 (max_speed_limit, min_speed_limit)
- [ ] 车道结束标记 (is_lane_ending)
- [ ] 车道线质量指示 (quality, quality_status)
- [ ] 曲线拟合渲染 (curve_vehicle_coord CubicCurve)

## 代码位置

`packages/suite-base/src/messageConverters/laneAndPathConverters.ts` → `emLanesConverter`

## Stop line 细节

`emLanesConverter` 现在会在处理 `lane_info[]` 时额外追加 stop line marker：

1. 仅处理 `roadmark_id != 0` 且 `roadmark_type in {5, 301}` 的 lane
2. 优先使用 `pts_center[]`，按 5m 间隔抽稀重建 center line
3. 若没有 `pts_center[]`，则回退到 `curve_center(c0..c3,start,end)` 每 0.5m 采样
4. 将 `mark_center` 投影到 center line 上，得到 stop line 落点
5. 使用投影段切线方向作为立柱朝向

Marker 规格：

- `ns=stop_line`
- `type=CUBE`
- `scale={x:0.3, y:lane.width, z:1.2}`
- `color=white`

隐藏 anchor 规格：

- `ns=traffic_light_anchor` 或 `ns=toll_gate_anchor`
- `type=CUBE`
- `scale.y=lane.width`
- `pose` 复用 stop line 投影位置与切线朝向
- `text` 内嵌 lane / hd lane 元数据，供状态层读取
- 默认隐藏，alpha=0
- 仍可作为兼容调试信息保留在 `MarkerArray` 中，但状态层当前优先直接从原始 `lane_info[]` 重建 anchor

文本规格：

- `ns=stop_line_info`
- `type=TEXT_VIEW_FACING`
- `text="STOP_LINE"`
- 默认隐藏
