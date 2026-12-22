# nn/LaneLines

> 来源: `perception_nn_msgs.msg.LaneLines`
> Proto: `proto/interface_msgs/perception_nn_msgs/proto/LaneLines.proto`, `LaneLine.proto`

## Proto 字段完整定义

```
LaneLines
├── header, common_header
└── lanelines: LaneLine[]
    ├── id: sfixed32
    ├── scene_type: LaneLineSceneType (uint32)
    ├── position: LaneLinePosition (int32)
    ├── line3d: SplitLine3F[]
    │   ├── points: PointXYZ[]        # (x, y, z: float)
    │   ├── line_curve: LineCurve     # (xmin, xmax, curve[])
    │   ├── color: LaneLineColor (uint32)
    │   └── type: LaneLineType (uint32)
    └── line2d: SplitLine2F[]         # 图像空间 (非 3D 视图)
        ├── points: PointXY[]
        └── cross_point: PointXYZI
```

## 枚举对照

### LaneLineType (perception_nn_msgs)

| 值  | 名称                              | 中文       |
| --- | --------------------------------- | ---------- |
| 0   | LANELINETYPE_UNKNOWN              | 未知       |
| 1   | LANELINETYPE_SINGLE_SOLID_LINE    | 单实线     |
| 2   | LANELINETYPE_SINGLE_DASHED_LINE   | 单虚线     |
| 3   | LANELINETYPE_DOUBLE_SOLID_LINE    | 双实线     |
| 4   | LANELINETYPE_DOUBLE_DASHED_LINE   | 双虚线     |
| 5   | LEFT_DASHED_RIGHT_SOLID           | 左虚右实   |
| 6   | LEFT_SOLID_RIGHT_DASHED           | 左实右虚   |
| 7   | DOUBLE_WHITE_DOUBLE_YELLOW_SOLID  | 双白双黄实 |
| 8   | DOUBLE_WHITE_DOUBLE_YELLOW_DASHED | 双白双黄虚 |
| 9   | LANELINETYPE_CURB_LINE            | 路沿       |

### LaneLineColor (perception_nn_msgs)

| 值  | 名称          | 中文 |
| --- | ------------- | ---- |
| 0   | COLOR_UNKNOWN | 未知 |
| 1   | WHITE         | 白色 |
| 2   | YELLOW        | 黄色 |

### LaneLinePosition (perception_nn_msgs)

| 值  | 名称             | 中文     |
| --- | ---------------- | -------- |
| 0   | POSITION_UNKNOWN | 未知     |
| -1  | EGO_LEFT         | 自车左侧 |
| 1   | EGO_RIGHT        | 自车右侧 |
| -2  | ADJACENT_LEFT    | 邻左     |
| 2   | ADJACENT_RIGHT   | 邻右     |
| -3  | THIRD_LEFT       | 第三左   |
| 3   | THIRD_RIGHT      | 第三右   |
| -5  | CURB_LEFT        | 路沿左   |
| 5   | CURB_RIGHT       | 路沿右   |

## 展示策略

> 展示风格对齐 RViz `/debug_tool/viz/em_lanes`，参考 [../visualconfig/lane-path-visualization.md](../visualconfig/lane-path-visualization.md)

### 几何层

| 元素          | 字段                                              | 渲染方式   | 颜色               | 透明度层次         |
| ------------- | ------------------------------------------------- | ---------- | ------------------ | ------------------ |
| **3D 车道线** | `line3d[].points[]`，无点时回退 `line_curve` 采样 | line strip | 按 `color` 分白/黄 | 按 `position` 分层 |

每个 lane → 每个 split → 独立 line entity。

不同来源 topic 在同一个 converter 内分流：

| Topic                | 几何来源                                | 线型                   | 颜色               | Label 前缀 |
| -------------------- | --------------------------------------- | ---------------------- | ------------------ | ---------- |
| `/perception/nn/vld` | `points` 与 `line_curve` 两套 namespace | 按 `type` 区分实/虚线  | 白/黄，路沿蓝色    | `[VLD]`    |
| `/perception/nn/avm_edge` | 仅 `line3d.points`                  | 复用 VLD 的实/虚线规则 | 普通线品红色，路沿蓝色 | `[AVM]`    |
| 其他 LaneLines topic | `points`，不足 2 点时回退 `line_curve`  | 实线                   | 按 `color` 分白/黄 | 无         |

**颜色增强（可选）**：根据 `line3d[].color` 字段分色：

- COLOR_YELLOW → 黄色 (1,1,0,0.5)
- COLOR_WHITE → 白色 (1,1,1,0.5)
- COLOR_UNKNOWN → 白色默认

### Label 层

仅对 `EGO_LEFT / EGO_RIGHT / ADJACENT_*` 显示一个标签，放在最长 split 中点上方：

```
#ID POSITION TYPE COLOR
例: #3 EGO_L SOLID WHITE
```

- 字体: 12px, `billboard + scale_invariant`
- 位置: 车道线中心点 z+0.4m
- 内容: ID + position + LaneLineType + LaneLineColor
- 非 TF 的 `header.frame_id`（如 `nn_models/*.hbm`）统一回落到 `vehicle`

### 设计决策表

| 决策项         | 选择                   | 理由                                         |
| -------------- | ---------------------- | -------------------------------------------- |
| 车道线默认颜色 | 白/黄                  | 利用 `color` 字段表达语义，不再额外造色      |
| 线宽           | 0.18 / 0.13 / 0.11m    | 按 `position` 强弱分层，自车相邻车道最清晰   |
| 曲线回退       | `line_curve` 采样      | `points` 为空时仍能保底显示                  |
| AVM 数据源     | 仅 `line3d.points`     | AVM 是近场短线，不叠加拟合曲线，避免重复显示 |
| AVM 区分       | 普通线品红色、路沿蓝色 + `[AVM]` | 普通线与 VLD 白/黄线区分，同时保留路沿语义颜色 |
| Label 位置     | 最长 split 中点 z+0.4m | 提高固定屏幕字号后的避让空间，降低文字遮挡   |
| Label 数量     | 每条 lane 最多一个     | 避免 split 多时满屏重复标签                  |

### 已实现

- [x] 3D 车道线渲染 (line strip)
- [x] 车道线 Label (ID + 类型 + 颜色)
- [x] 帧间实体清理 (避免旧车道线残留)
- [x] AVM points-only 车道线渲染、蓝色路沿与 VLD 视觉区分

### 待增强

- [ ] 车道区域半透明面（相邻车道线之间）
- [ ] scene_type 场景类型区分颜色
- [ ] position 位置标注

## 代码位置

`packages/suite-base/src/messageConverters/laneAndPathConverters.ts` → `nnLaneLinesConverter`
