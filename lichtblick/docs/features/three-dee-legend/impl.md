# 3D 图例：实现细节

> 功能入口见 [README.md](./README.md)

## 数据模型（`legendTopicMap.ts`）

```typescript
// 色块形状，与 3D 实际图元一致
type LegendShape =
  | "block"
  | "line"
  | "dashedLine"
  | "arrow"
  | "text"
  | "points"
  | "fence"
  | "radarPassable"
  | "radarObstacle"
  | "radarBox"
  | "radarMotorcycle"
  | "radarPedestrian"
  | "radarUnknown";

// 离散分类条目：色块（可带形状）、内嵌色带、分组小标题
type CategoricalEntry = { label; description? } & (
  | { kind?: "swatch"; color; shape? }
  | { kind: "colorbar"; stops; min; max; unit }
  | { kind: "header" }
);

// 图例颜色展示模式
type LegendColor =
  | { kind: "single"; color; shape? } // 单色（NN/VLD/AVM/OCC 单色 topic）
  | { kind: "categorical"; entries } // 离散语义（EM/OCC 类型、决策、红绿灯）
  | { kind: "colorbar"; stops; min; max; unit } // 连续（prediction 速度）
  | { kind: "blocks"; colors }; // 兜底多色（未匹配规则的 runtime 多色）
```

## 匹配流程

`getLegendItemForTopic(topicName, fallback)`：

1. 遍历 `TOPIC_MATCH_RULES`，按 topic 名（字符串 includes 或正则）匹配第一条命中的规则。
2. 命中后：用户自定义色（`fallback.color`，来自 `config.topics[name].color`）为第一优先级；否则用规则色。`useTopicLabel: true` 的规则（OCC）用 topic 末段路径作标题。
3. 未命中：依次回退到 用户色 → runtime 实际色（`actualColors`，从 renderer Markers 收集）→ schemaName 动态着色代表色 → 中性灰。

## 颜色单一来源（`colors.ts`）

所有图例颜色 import 自 `messageConverters/colors.ts`，converter 与 renderable 也引用同一份：

| 常量                                               | 用途                            | 引用方                                            |
| -------------------------------------------------- | ------------------------------- | ------------------------------------------------- |
| `EM_TYPE_COLORS`                                   | EM / OCC 按类型着色的障碍物色板 | obstacleConverters · markerHelpers · 图例         |
| `NN_COLORS` / `VLD_LINE_COLORS` / `AVM_LINE_COLOR` | NN 障碍物 / VLD、AVM 车道线颜色 | obstacleConverters · laneAndPathConverters · 图例 |
| `OCC_POLYGON_COLOR` / `OCC_TARGET_POLYGON_COLOR`   | OCC polygon 绿 / 红固定色       | obstacleConverters · 图例                         |
| `VOCC_POLYGON_COLOR`                               | VOCC polygon 单一橙色           | obstacleConverters · 图例                         |
| `EM_LANE_*_COLOR`                                  | EM 车道标线/中心线/左右边界     | laneAndPathConverters · 图例                      |
| `PLANNING_PATH_COLOR` / `PLANNING_DECISION_COLORS` | 规划路径 / 决策围栏             | laneAndPathConverters · 图例                      |
| `SPEED_GRADIENT_SAMPLES` / `SPEED_COLOR_MAX`       | 速度色带（0–28 m/s）            | markerHelpers · 图例                              |
| `LEAD_TRACTOR/TRAILER_COLOR`                       | 前车牵引车/挂车                 | obstacleConverters · 图例                         |
| `EGO_TRACTOR/TRAILER_COLOR`                        | 自车牵引车/挂车                 | EgoVehicles · 图例                                |
| `TRACK_EGO/LEAD_COLOR`                             | 历史轨迹主车/领航车             | TrackHistory · 图例                               |
| `TRAILER_DETECT_HEAD/BODY_COLOR`                   | 挂车检测轮廓                    | obstacleConverters · 图例                         |
| `REF_LINE_CURRENT/OTHER/TURN_COLOR`                | 参考线当前/其他/转向            | pncConverters · 图例                              |
| `AES_VIRTUAL_TARGET_COLOR`                         | AES 虚拟目标矩形框              | pncConverters · 图例                              |
| `OBSTACLE_LABEL_COLOR` / `HEADING_ARROW_COLOR`     | 障碍物标签/朝向箭头             | obstacleConverters · 图例                         |
| `FOUR_D_RADAR_STATIC/MOVING/LABEL_COLOR`           | 4D 雷达动静图标与标签           | FrontFourDRadar · 图例                            |

交通灯/闸机颜色来自 `renderables/TrafficControlShared.ts`（`TRAFFIC_LIGHT_*`、`TOLL_GATE_*`），图例直接 import（渲染扩展是颜色源）。

## 规则覆盖的 topic

| 规则 pattern                                     | 分组     | 图例类型                                                                                      |
| ------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------- |
| `/fuod\|fond\|foud/i`、`lod`、`fu25d`            | 障碍物   | single（NN topic 单色）                                                                       |
| `/em.*obstacle\|obstacle.*em/i`                  | 障碍物   | categorical（类型色 box + 前车 + 朝向/速度箭头 + 标签组成）                                   |
| `occ_polygons_target`                            | 障碍物   | single line（RViz 固定红色目标 polygon）                                                      |
| `occ_polygons`                                   | 障碍物   | single line（RViz 固定绿色 polygon）                                                          |
| `/occ_\|\/occ$/i`（useTopicLabel）               | 障碍物   | categorical（类型色板 + 速度箭头 + 标签组成）                                                 |
| `vocc_polygons?`                                 | VOCC     | single line（仅橙色 polygon 轮廓，不展示类型/速度/标签）                                      |
| `front_4d_radar`                                 | 雷达     | categorical（动静红/黄 + 可穿越空心圆、不可穿越实心色块、其余类型形状含障碍菱形与卡车/轿车感知尺寸外框矩形、摩托、行人、实心圆图标 + 速度色带 + 标签） |
| 完整路径段 `vld`                                 | 车道线   | categorical line/dashedLine                                                                   |
| 完整路径段 `avm_edge`                            | 车道线   | categorical line/dashedLine（普通线品红、路沿蓝色，points-only）                              |
| `/em[/_]lanes/i`                                 | 车道线   | categorical line/dashedLine（左/右边界 + 标线 + 红色虚线中心线）                              |
| `planning`                                       | 轨迹     | categorical（参考路径 line + 速度色带 + 决策围栏 fence）                                      |
| `/prediction$`                                   | 障碍物   | categorical（动态预测框绿色、静态预测框灰色、预测轨迹速度色带）                               |
| `track_history`                                  | 轨迹     | categorical points（主车白 / 领航车红）                                                       |
| `ref_lines`                                      | 轨迹     | categorical（当前/其他车道 line + 转向 arrow）                                                |
| `/pnc/safety_control`、`/v2v/pnc/safety_control` | PNC      | single line（AES 虚拟目标矩形框）                                                             |
| `ego_model`                                      | 自车     | categorical（牵引车红 / 挂车白）                                                              |
| `lead_vehicle_model`                             | 领航车   | categorical（牵引车橙 / 挂车白）                                                              |
| `trailer_detection`                              | 自车     | categorical line（牵引车轮廓青 / 挂车轮廓橙）                                                 |
| `nn/tlr`                                         | 交通控制 | categorical（红/绿/黄灯）                                                                     |
| `nn/tan`                                         | 交通控制 | categorical（闸机关/开/未知）                                                                 |

## 渲染（`Legend.tsx`）

- `ShapeSwatch`：按 `LegendShape` 渲染色块。`line`=线段、`dashedLine`=SVG 虚线、`arrow`=SVG 箭头、`text`=`T` 字符、`points`=三圆点、`fence`=半透明填充+实线边（`withCssAlpha` 派生 alpha）；`radarMotorcycle`/`radarPedestrian` 直接渲染 `assets/motor.png`、`assets/person.png`（与 3D billboard 一致），其余 `radar*` 用 SVG 绘制俯视形状；默认方块。
- categorical 条目支持三种：`header`（分组小标题）、`colorbar`（内嵌色带 + min/max 刻度）、`swatch`（形状色块 + 标签）。
- EM 的 `标签说明`子组以紧凑字段行解释三行 label：`#` 是障碍物 ID 前缀、`⚠` 表示安全相关目标；字段依次为 `前缀 / ID / 类型`、`距离 / 速度 / type`、`theta / 长×宽×高`。
- EM 的展开项按父子结构组织为 `目标类型`（类型语义色）、`前车模型`（牵引车/挂车）、`运动信息`（朝向/速度箭头）和`标签说明`（文字字段）。
- Prediction 的图例沿用同一组前三行标签说明，并额外列出第四行的 `状态 / 跟踪时长`；几何图元分为 `预测目标` 和 `预测轨迹` 两个父组。
- 折叠：category 分组可折叠（`collapsedCategories`）；categorical/colorbar 图例项默认折叠（`expandedItems`，点击行展开），行尾 chevron 指示状态，支持键盘 Enter/Space。
- runtime 颜色：`collectMarkerTopicColors` 从 renderer 的 Markers/Polygons/SceneEntities/PointClouds 扩展收集实际渲染色，作为未匹配规则 topic 的兜底。

## 已知坑

- `fond`/`foud` 是 `fuod` 的命名变体，converter 与图例必须使用同一组 topic 匹配，否则会落默认白，图例与渲染会不一致。
- `vld`/`avm_edge` 都按完整 topic 路径段匹配；AVM 图例必须与 points-only 的普通线品红、路沿蓝色渲染保持一致。
- `tlr`/`tan` 用精确路径 `nn/tlr`、`nn/tan` 匹配，避免 `tan` 子串误配 "constant"/"distance" 等 topic。
- OCC polygon 轮廓按 RViz 固定绿色（目标 topic 固定红色）；VOCC polygon 使用独立橙色图例。VOCC 规则必须排在 `occ_polygons` 规则之前，因为 `vocc_polygons` 字符串包含 `occ_polygons`；OCC 朝向箭头仍使用类型色，图例不单独列。
- `/perception/em/predictionleadervehicle` 仍参与 3D 渲染，但不单独生成 Legend，避免与普通 Prediction 项重复。
- `colorToCss` 输出不透明 `rgb()`（丢弃 alpha），图例展示基色；fence 形状再用 `withCssAlpha` 派生半透明填充。
