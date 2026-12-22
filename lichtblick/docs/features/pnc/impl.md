---
status: draft
owner: AI
source_paths:
  - packages/suite-base/src/messageConverters/builtinConverters.ts
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/messageConverters/pncConverters.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/markerHelpers.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
  - proto/inter/interface_msgs/planning_msgs/proto/{Planning,LaneChangeStatus,ObstacleDecision,ParkingSpace}.proto
  - packages/suite-base/src/assets/dreamview/decision/*
  - packages/suite-base/src/panels/Plot/Plot.tsx
  - packages/suite-base/src/panels/Plot/PlotCoordinator.ts
  - packages/suite-base/src/panels/Plot/utils/config.ts
  - packages/suite-base/src/panels/Plot/utils/messageConversion.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/markers/MarkerPool.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/markers/RenderableMeshResource.ts
  - packages/suite-web/public/autodrive-layouts.json
last_updated: 2026-10-13
---

# PNC 可视化实现

> 产品设计见 [design.md](./design.md)
> 配置总览见 [README.md](./README.md)

## 数据流

```
ebag 文件
  │
  ├─ scripts/dump-ebag-frames.ts
  │   解析 ebag → dump/{NNNN}-{topic}.json
  │
  ▼
dump/*.json (protobuf 解码后的消息)
  │
  ├─ MessageConverter
  │   ├─ 3D/Overlay: → "visualization_msgs.msg.MarkerArray"
  │   │   ├─ PNC 文本转换器: safety/control → TEXT_VIEW_FACING
  │   │   └─ PNC 3D 转换器: planning/ref_lines/control_debug → lines/spheres/meshes/texts
  │   └─ Plot schema: → "lichtblick.PlanningDebugPlots" / "lichtblick.ControlDebugPlots"
  │       将 Dreamview 风格 debug 图重排成稳定字段名
  │
  ▼
visualization_msgs.msg.MarkerArray / lichtblick.*DebugPlots
  │
  ├─ ThreeDeeRender > Markers.ts
  │   渲染到 3D Canvas
  └─ Plot
      通过 per-path `convertTo` 订阅当前帧与 range 历史数据
  │
  ▼
3D Canvas (Three.js) / PNC Monitor Plots
```

## 时间戳对齐

PNC、规划和控制类消息在反序列化入口统一处理 `common_header.timestamp_sec`：有效值转换
为内部 `{ sec, nsec }` 后覆盖 `header.stamp`；如果原消息没有 `header`，则补充标准消息头。
原始时间保存在原消息头的 `originstamp`。各 converter 只读取归一化后的 `header.stamp`，
因此 Marker、规划决策和跨 topic 缓存共享同一条业务时间轴。没有业务时间字段的标准 ROS
消息保留原始时间；无可用消息时间时才回退到 `event.receiveTime`。

## 消息转换器架构

### 转换器清单（部分仍在逐步注册）

| 转换器                     | fromSchemaName                     | toSchemaName                         | 处理的消息       |
| -------------------------- | ---------------------------------- | ------------------------------------ | ---------------- |
| `pncSafetyConverter`       | `safety_msgs.msg.SafetyOutput`     | `visualization_msgs.msg.MarkerArray` | 0007, 0276       |
| `pncControlConverter`      | `control_msgs.msg.Control`         | `visualization_msgs.msg.MarkerArray` | 0026             |
| `pncControlDebugConverter` | `control_msgs.msg.ControlDebug`    | `visualization_msgs.msg.MarkerArray` | 0027             |
| `planningConverter`        | `planning_msgs.msg.Planning`       | `visualization_msgs.msg.MarkerArray` | 0271             |
| `pncRefLinesConverter`     | `planning_msgs.msg.ReferenceLines` | `visualization_msgs.msg.MarkerArray` | 0278             |
| `pncV2vConverter`          | 上述类型（通过 topic 前缀区分）    | `visualization_msgs.msg.MarkerArray` | 0065, 0153, 0158 |

### 现有可复用的转换器

| 转换器                             | fromSchemaName                       | 说明                      |
| ---------------------------------- | ------------------------------------ | ------------------------- |
| MarkerArray 转换器（已有或需新增） | `visualization_msgs.msg.MarkerArray` | 直接处理 0030, 0273, 0279 |

### 注册方式

在 `builtinConverters.ts` 中新增：

```typescript
import { pncSafetyConverter } from "./pncConverters";
import { pncControlConverter } from "./pncConverters";
import { pncPlanningConverter } from "./pncConverters";
import { pncControlDebugConverter, pncRefLinesConverter } from "./pncConverters";
// ... etc

const builtinConverters = [
  // ... 现有转换器
  pncSafetyConverter,
  pncControlConverter,
  pncPlanningConverter,
  pncRefLinesConverter,
  pncControlDebugConverter,
  pncV2vSafetyConverter,
  pncV2vControlConverter,
  pncV2vPlanningConverter,
];
```

## 关键数据结构

### planning/control debug → Plot schema 映射

```typescript
type PlanningDebugPlots = {
  path: {
    sTheta: { x: number[]; tractorTheta: number[]; trailerTheta: number[] };
    referenceTheta: { x: number[]; refTheta: number[] };
    sKappa: { x: number[]; kappa: number[] };
    referenceKappa: { x: number[]; refKappa: number[]; filterKappa: number[] };
  };
  speed: {
    sT: { x: number[]; pathLength: number[]; qp: number[]; upperBound: number[] };
    vT: { x: number[]; qp: number[]; speedBound: number[] };
    aT: { x: number[]; dp: number[]; qp: number[] };
    jerkT: { x: number[]; qp: number[] };
  };
  debug: {
    regularBoundary: {
      x: number[];
      laneBoundLeft: number[];
      laneBoundRight: number[];
      obstacleBoundLeft: number[];
      obstacleBoundRight: number[];
    };
    sLPath: { x: number[]; ocpRegular: number[]; targetL: number[] };
    sLBounds: {
      x: number[];
      laneLowerBound: number[];
      laneUpperBound: number[];
      obstacleLowerBound: number[];
      obstacleUpperBound: number[];
    };
    xYCenterline: { x: number[]; y: number[] };
    xYPaths: { tractorX: number[]; tractorY: number[]; trailerX: number[]; trailerY: number[] };
    xYBounds: {
      laneBoundLeftX: number[];
      laneBoundLeftY: number[];
      laneBoundRightX: number[];
      laneBoundRightY: number[];
      obstacleBoundLeftX: number[];
      obstacleBoundLeftY: number[];
      obstacleBoundRightX: number[];
      obstacleBoundRightY: number[];
    };
  };
};

type ControlDebugPlots = {
  tracking: {
    mpcSError: number;
    mpcLError: number;
    headingError: number;
    lateralErrorRate: number;
  };
  trajectory: {
    relativeTime: number[];
    speed: number[];
    acceleration: number[];
    jerk: number[];
    station: number[];
    theta: number[];
    kappa: number[];
    dKappa: number[];
  };
  latency: {
    controlCycleTimeMs: number;
    controlNodeCostTimeMs: number;
    mpcCostTimeMs: number;
    preDebugCostTimeMs: number;
    longitudinalCostTimeMs: number;
    lateralCostTimeMs: number;
    slMpcCostTimeMs: number;
    postDebugCostTimeMs: number;
  };
};
```

### 候选轨迹样式与 cost 标签

`planningConverter` 过滤候选的非有限 `path_point.x/y`，有效点数大于 1 时按 cost 升序最多保留三条。线宽为 `(0.22 + 0.28 * importance) * 0.5`，点高按 cost 排名设为 `z=1.5 / 1.4 / 1.3m`，最低 cost 候选最高，高于 `traj` 的 `0.1m` 和原始 z=0 时领航车预测轨迹的 `1m`（`buildPredictionTrajectoryMarker` 对原始 z 加 `1m`）。候选基高为 `1.3m`，按排名每提高一级再加 `0.1m`，使用固定展示层级，无跨 topic 状态。按 cost 排名从 `colors.ts` 的 `CANDIDATE_TRAJECTORY_COLORS` 选择粉色 / 绿色 / 亮青蓝，线条 alpha 分别为 0.8 / 0.45 / 0.4，供 converter 与 planning 图例复用。

每条线的 ID 为 `5200 + rank`，文本为 `5300 + rank`，共用 `candidate_traj` namespace。文本锚点在点列的 `(rank + 1) / 4` 位置做线段插值，z 为所属轨迹高度加 `0.15m`（`1.65 / 1.55 / 1.45m`）；`makeText` 生成面向相机、屏幕固定 14px 的 `cost=0.00`，世界字号覆盖模式用 `0.26m`，非法 cost 显示 `cost=N/A`。文本采用线色且 alpha=1，保持小字可读。

线和文本使用相同的 `vehicle` frame、`getEffectiveEventTime(event)` stamp 和 topic-local identity diff。候选缩减或清空时同步删除消失的线及标签，旧 schema 缺少候选字段时不留残余；无需新增 namespace 或迁移默认布局。详细规则与限制见 [planning-visualization.md](./planning-visualization.md)。

### safety_msgs.msg.SafetyOutput → MarkerArray 映射

```typescript
function safetyOutputToMarkerArray(msg: SafetyOutput, event: MessageEvent): MarkerArray {
  const isV2v = event.topic.startsWith("/v2v/");
  const vehicleId = extractVehicleId(msg.common_header.vehicle_id);
  const prefix = isV2v ? `V2V[${vehicleId}]` : "PNC";

  const text = isV2v
    ? `${prefix} Safety | risk_type:${msg.risk_type} risk_level:${msg.risk_level} | error_code:${msg.error_code}`
    : [
        `${prefix} SafetyMonitor | risk_type:${msg.risk_type} risk_level:${msg.risk_level} | seq:${msg.common_header.sequence_num} error_code:${msg.error_code}`,
      ].join("\n");

  // 如果有 safety_control_debug
  const debugText = msg.safety_control_debug
    ? `debug: obs_id:${msg.safety_control_debug.target_obstacle_id} dist:${msg.safety_control_debug.current_distance.toFixed(1)} d_min:${msg.safety_control_debug.d_min.toFixed(1)} ttc:${msg.safety_control_debug.ttc.toFixed(2)}`
    : "";

  return {
    deletions: _prevSafetyIds,
    entities: [makeTextEntity(text + "\n" + debugText, /* position */, /* color */)],
  };
}
```

### planning_msgs.msg.Planning → MarkerArray 映射

```typescript
function planningToMarkerArray(msg: Planning, event: MessageEvent): MarkerArray {
  const markers: Marker[] = [];

  // 1. 规划路径 LINE_STRIP（path_point → 较细参考路径线）
  if (msg.path_point.length > 0) {
    markers.push(makePathLine(msg.path_point));
    markers.push(makePathAnchors(msg.path_point));
  }

  // 2. 规划轨迹 LINE_STRIP（trajectory_point → 略宽于 path 的速度渐变执行轨迹）
  if (msg.trajectory_point.length > 0) {
    markers.push(makeTrajectoryLine(msg.trajectory_point));
  }

  // 3. 规划元数据标签
  markers.push(makePlanningLabel(msg));

  // 4. 主决策 → Dreamview 风格 mainDecision 分组（由现有 proto 字段合成）
  markers.push(makeMainDecision(msg));

  // 5. 障碍物决策 → Dreamview 风格 objectDecision 分组
  msg.obstalce_decision.forEach((decision) => {
    markers.push(makeObjectDecision(decision));
  });

  return {
    markers,
  };
}
```

### planning_msgs.msg.ReferenceLines → MarkerArray 映射

```typescript
function refLinesToMarkerArray(msg: ReferenceLines): MarkerArray {
  const markers: Marker[] = [];

  msg.reference_lines.forEach((line, i) => {
    const points = line.reference_points.map((p) => ({ x: p.x, y: p.y, z: 0 }));
    const color =
      i === 0
        ? { r: 1, g: 1, b: 1, a: 0.5 } // 当前车道高亮
        : { r: 0.7, g: 0.7, b: 0.7, a: 0.3 };

    markers.push(makeLineStrip(i === 0 ? "current_lane" : "other_lane", i, header, points, color));

    if (line.turn_signal !== 0 && isFinite(line.turn_point.x) && isFinite(line.turn_point.y)) {
      const turnHeading =
        line.turn_signal === 1 ? line.turn_theta + Math.PI / 2 : line.turn_theta - Math.PI / 2;
      const center = { x: line.turn_point.x, y: line.turn_point.y, z: 0 };
      const tip = {
        x: center.x + Math.cos(turnHeading) * 5,
        y: center.y + Math.sin(turnHeading) * 5,
        z: 0,
      };

      markers.push(makeSphere("refline_turn", 1000 + i * 2, header, center, ORANGE, 2, 2, 2));
      markers.push(makeArrow("refline_turn", 1001 + i * 2, header, center, tip, ORANGE));
    }
  });

  return { markers };
}
```

## 关键设计决策

### topic 前缀区分自车 vs V2V

V2V 消息 (`/v2v/pnc/*`) 与自车消息 (`/pnc/*`) 使用相同的消息类型，但需要不同的渲染参数：

- **颜色区分**：V2V 数据使用紫色系 {r:0.8, g:0.4, b:1.0}
- **显示密度**：V2V 数据更精简（他车不发送 debug 细节）
- **文本前缀**：V2V 标签带 `[vehicle_id]` 前缀

### 坐标系

PNC converter 生成的 safety、control、control_debug、reference lines、planning、
trajectory、lane lines 和 routing MarkerArray 全部固定使用 `frame_id: "vehicle"`。
消息自身携带的帧名不会覆盖该约定，因为这些业务消息中的点已经是车体坐标。

### MarkerArray 直接转换 vs 自定义消息转换

| 方式                 | 适用                                                                  | 优点                     | 缺点               |
| -------------------- | --------------------------------------------------------------------- | ------------------------ | ------------------ |
| MarkerArray 直接转换 | 0030 (predicted_trajectory), 0279 (debug_marker), 0273 (track_marker) | 标准化，无需了解业务语义 | 无自定义样式灵活性 |
| 自定义消息转换       | 0271 (planning), 0278 (ref_lines), Overlay 消息                       | 完全控制渲染样式         | 需了解业务字段语义 |

### 参考线去重

0278 (ref_lines) 和 0279 (debug_marker) 包含相同的参考线数据。选择：

- **优先使用 ref_lines (0278)**：包含元数据 (id, length, type, turn_signal)
- **turn marker 走 ref_lines 本地派生**：RViz 在 lead-vehicle refline 上额外画 `SPHERE + ARROW`，Foxglove 通过 `turn_point / turn_signal / turn_theta` 在 `pncRefLinesConverter` 里本地补齐，而不是依赖 `/pnc/debug_marker`
- **debug_marker (0279) 作为备选**：如果不想开发自定义转换器，可直接复用 MarkerArray 转换

### 实体 ID 命名规范

```
pnc_safety_text
pnc_control_text
pnc_planning_traj
pnc_planning_path_{i}
pnc_planning_label
pnc_ref_line_{i}
matched_position_point_marker
matched_point_marker
planning_trajectory
resample_trajectory
predicted_trajectory
v2v_safety_text
v2v_control_text
v2v_planning_text
```

## 已知坑

1. **planning 消息体积**：119 轨迹点 + 160 路径点仍然偏大，当前实现将 path 收敛为较细参考线 + 稀疏锚点，并让 traj 略宽且整体抬高 `0.05m`，避免互相遮挡和 z-fighting。

2. **V2V 消息空字段**：`trajectory_point`、`path_point`、`debug` 通常为空，转换器需做空检查。

3. **decision 视觉对齐**：当前实现直接复用 Dreamview Plus 的 decision 图片资源。`object_decision` 使用 `fence-object-*.png` 和 `object-*.png`；`main_decision` 使用 `fence-main-stop.png`、`main-stop.png`、`change-lane-left/right.png` 等资源，并通过 `MESH_RESOURCE` 的图片平面渲染能力挂进 3D。为避免 fence 在侧视角下退化成一条不可见的面，贴图后额外叠加了一层约 `0.35m` 厚的窄长方体和线框。

4. **safety_monitor vs safety_control 区分**：两个 topic 使用相同数据类型 `safety_msgs.msg.SafetyOutput`，通过 topic 名称区分：
   - `/pnc/safety_monitor` → safety_monitor_overlay（精简，20px 高）
   - `/pnc/safety_control` → safety_control_overlay（含 debug，40px 高）

5. **decision 分层策略**：参考 Dreamview Plus，将 decision 分成 `main_decision` 和 `object_decision` 两个显隐分组。前者对应 ego-level 决策提示，后者仅对应 STOP/FOLLOW/OVERTAKE 障碍物级 fence/icon；YIELD、NUDGE、IGNORE 和未知类型不输出 marker。由于当前 planning proto 没有 Apollo 那种独立 `mainDecision.stopReason/changeLaneType` 结构，`main_decision` 只能基于 `estop`、`temporary_stop_request`、`reach_destination_stop`、`pull_over_hold_req`、`lane_change_status` 和 `lateral_shift_obstacle` 合成；不得从 `target_lane_id != lane_id` 推断变道。`lane_change_status` 固定按协议值 `0/2/3` 解码。

6. **停车位有效性**：`parking_space` 只有 `id >= 0` 且 polygon 至少有三个点时才转为 `parking_space` 闭合线框，和 proto 对“负 id 或空 polygon 表示无停车位”的约定一致。

7. **decision 关联线策略**：只有 OVERTAKE 会画关联虚线，从 decision fence 中心连到障碍物中心；YIELD 本身不再生成 object decision marker。

8. **object decision 坐标有效性**：`ObstacleDecision.fence_point` 是可选字段。仅当 `fence_point.x/y` 都是有限数值时才生成 fence；`z` 或 `fence_heading` 缺失时分别安全回退为 `0`。不能为缺失的 `fence_point` 构造 `{0, 0, 0}`，否则会和主决策在原点重叠，产生伪 STOP fence。

9. **Plot convertTo 不是全局自动生效**：当前实现只给 Plot 面板补了 `convertTo` 路径能力，并在 Plot 内部同时处理当前帧消息和 range 消息；其他面板如果后续也要消费归一化 schema，仍需各自接入。

10. **track_marker 数据稀疏**：当前帧无有效数据，转换器需处理仅含 DELETEALL 的情况（返回空 entities 即可）。

11. **NN frame_id 归一化**：NN 感知消息里 `header.frame_id` 可能是模型路径（如 `nn_models/*.hbm`），不能直接作为 3D frame，需统一回落到 `vehicle`。

12. **control_debug 与 RViz 一致性问题**：rviz_data_bridge 中 `matched_point_marker` 当前使用 `position_match_point` 坐标，Lichtblick converter 为保持两套工具显示一致，也按该行为输出；后续若 RViz 修复，需要同步改 `pncControlDebugConverter`。

13. **decision 图片对象池复用**：planning 每帧以 `DELETEALL` 开头，decision fence 和 billboard icon 又同属 `MESH_RESOURCE`。`MarkerPool` 必须优先复用 `mesh_resource` 相同的实例；如果仅按类型 LIFO 复用，fence 与 icon 会逐帧互换实例，触发异步图片替换和短暂隐藏，表现为 fence 上方图标持续闪烁。资源池找不到相同 URL 时才允许回退到普通类型复用。

## 文件规划

```
packages/suite-base/src/messageConverters/
├── builtinConverters.ts       # 注册新转换器
├── pncConverters.ts           # PNC Overlay 转换器（safety/control）
├── pncPlanningConverter.ts    # Planning 3D 转换器
├── pncRefLinesConverter.ts    # RefLines 3D 转换器
└── markerArrayConverter.ts    # MarkerArray 通用转换器（如不存在则新增）
```
