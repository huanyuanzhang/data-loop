// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 图例映射规则：topic → 图例项
// 颜色来源于 messageConverters/colors.ts，确保与实际渲染颜色一致（DRY）。
//
// 着色语义分类：
// - topic 单色（Prediction / NN box）：展示 topic 级固定颜色
// - 连续着色（planning/prediction 按速度）：colorbar，展示带数值的色带
// - 单色 topic（NN/VLD/AVM/OCC 等）：single，展示颜色 + 语义标签
// - 动态着色扩展（PointCloud/Grid 等）：single 代表色 + tooltip 说明

import {
  TOLL_GATE_CLOSED,
  TOLL_GATE_OPEN,
  TOLL_GATE_UNKNOWN,
  TRAFFIC_LIGHT_GREEN,
  TRAFFIC_LIGHT_RED,
  TRAFFIC_LIGHT_YELLOW,
} from "./renderables/TrafficControlShared";
import {
  AEB_LABEL_COLOR,
  AES_VIRTUAL_TARGET_COLOR,
  AVM_LINE_COLOR,
  CANDIDATE_TRAJECTORY_COLORS,
  EGO_TRACTOR_COLOR,
  EGO_TRAILER_COLOR,
  EM_LANE_CENTER_COLOR,
  EM_LANE_LEFT_BOUNDARY_COLOR,
  EM_LANE_MARK_COLOR,
  EM_LANE_RIGHT_BOUNDARY_COLOR,
  EM_TYPE_COLORS,
  FUSION_OCC_LABEL_COLOR,
  FUSION_OCC_POLYGON_COLOR,
  FUSION_OCC_VELOCITY_COLOR,
  FOUR_D_RADAR_LABEL_COLOR,
  FOUR_D_RADAR_MOVING_COLOR,
  FOUR_D_RADAR_STATIC_COLOR,
  HEADING_ARROW_COLOR,
  LEAD_TRACTOR_COLOR,
  LEAD_TRAILER_COLOR,
  NN_COLORS,
  NN_OCC_COLORS,
  OCC_POLYGON_COLOR,
  OCC_TARGET_POLYGON_COLOR,
  OBSTACLE_LABEL_COLOR,
  PLANNING_DECISION_COLORS,
  PLANNING_PATH_COLOR,
  PREDICTION_BOX_COLOR,
  REF_LINE_CURRENT_COLOR,
  REF_LINE_OTHER_COLOR,
  REF_LINE_TURN_COLOR,
  SAFETY_VIRTUAL_SCENE_PREDICTION_COLOR,
  SPEED_COLOR_MAX,
  SPEED_GRADIENT_SAMPLES,
  SENSOR_FRAME_RADAR_COLOR,
  TRAILER_DETECT_BODY_COLOR,
  TRAILER_DETECT_HEAD_COLOR,
  TRACK_EGO_COLOR,
  TRACK_LEAD_COLOR,
  VLD_CURB_COLOR,
  VLD_LINE_COLORS,
  VOCC_POLYGON_COLOR,
  colorToCss,
} from "../../messageConverters/colors";

// ── 类型定义 ────────────────────────────────────────────────────────────────

/** 图例色块的几何形状：与 3D 中实际渲染图元一致 */
export type LegendShape =
  | "block"
  | "line"
  | "dashedLine"
  | "arrow"
  | "text"
  | "aebText"
  | "points"
  | "fence"
  | "radarPassable"
  | "radarObstacle"
  | "radarBox"
  | "radarSolid"
  | "radarMotorcycle"
  | "radarPedestrian"
  | "radarUnknown";

/** 离散分类条目：色块（可带形状）、内嵌色带或分组小标题 */
export type CategoricalEntry = {
  label: string;
  description?: string;
} & (
  | { kind?: "swatch"; color: string; shape?: LegendShape }
  | { kind: "colorbar"; stops: string[]; min: number; max: number; unit: string }
  | { kind: "header" }
);

/** 图例颜色展示模式 */
export type LegendColor =
  | { kind: "single"; color: string; shape?: LegendShape }
  | { kind: "categorical"; entries: CategoricalEntry[] }
  | { kind: "colorbar"; stops: string[]; min: number; max: number; unit: string }
  | { kind: "blocks"; colors: string[] };

/** 图例项 */
export type LegendItem = {
  category: string;
  label: string;
  color: LegendColor;
  topicName: string;
  description?: string;
};

/** topic 匹配规则 */
type TopicMatchRule = {
  pattern: string | RegExp;
  category: string;
  label: string;
  color: LegendColor;
  description?: string;
  /** 为 true 时用 topic 末段路径作标题（区分同规则下的多个 topic） */
  useTopicLabel?: boolean;
};

/** fallback 信息：从 topic settings 与 schema 中提取的可选字段 */
export type TopicFallback = {
  color?: string;
  schemaName?: string;
  actualColors?: string[];
};

// ── 常量 ────────────────────────────────────────────────────────────────────

const FALLBACK_CATEGORY = "其他";
const FALLBACK_COLOR = "rgb(160, 160, 160)";
const DYNAMIC_CATEGORY = "动态着色";
const DYNAMIC_REPRESENTATIVE_COLOR = "rgb(0, 230, 255)";

// ── 速度色带（连续着色，与 markerHelpers.speedToTrajectoryColor 同源）───────

const SPEED_COLORBAR_STOPS: string[] = SPEED_GRADIENT_SAMPLES.map(colorToCss);

// ── 障碍物类型色板（OCC 等仍使用，与 markerHelpers.colorForType 同源）──────

const OBSTACLE_TYPE_ENTRIES: CategoricalEntry[] = [
  { label: "VEHICLE", color: colorToCss(EM_TYPE_COLORS.VEHICLE) },
  { label: "PEDESTRIAN", color: colorToCss(EM_TYPE_COLORS.PEDESTRIAN) },
  { label: "BICYCLE", color: colorToCss(EM_TYPE_COLORS.BICYCLE) },
  { label: "TRAFFICCONE", color: colorToCss(EM_TYPE_COLORS.TRAFFICCONE) },
  { label: "UNKNOWN", color: colorToCss(EM_TYPE_COLORS.UNKNOWN) },
  { label: "UNKNOWN_MOVABLE", color: colorToCss(EM_TYPE_COLORS.UNKNOWN_MOVABLE) },
  { label: "UNKNOWN_UNMOVABLE", color: colorToCss(EM_TYPE_COLORS.UNKNOWN_UNMOVABLE) },
];

const SPEED_ARROW_ENTRY: CategoricalEntry = {
  label: "速度箭头",
  kind: "colorbar",
  stops: SPEED_COLORBAR_STOPS,
  min: 0,
  max: SPEED_COLOR_MAX,
  unit: "m/s",
  description: "按速度着色的矢量箭头",
};

const PREDICTION_CATEGORICAL_ENTRIES: CategoricalEntry[] = [
  { kind: "header", label: "预测目标" },
  { label: "预测框（动态）", color: colorToCss(PREDICTION_BOX_COLOR) },
  {
    label: "预测框（静态）",
    color: "rgb(128, 128, 128)",
    description: "is_static=true 时使用灰色",
  },
  { kind: "header", label: "预测轨迹" },
  {
    label: "预测轨迹",
    kind: "colorbar",
    stops: SPEED_COLORBAR_STOPS,
    min: 0,
    max: SPEED_COLOR_MAX,
    unit: "m/s",
    description: "按轨迹点速度着色",
  },
  { kind: "header", label: "标签说明" },
  { kind: "header", label: "# 障碍物 ID 前缀；⚠ = 安全相关障碍物" },
  {
    label: "前缀  ID  类型\n距离  速度  type\ntheta  长×宽×高\n状态  跟踪时长",
    shape: "text",
    color: colorToCss(OBSTACLE_LABEL_COLOR),
  },
];

const SAFETY_VIRTUAL_SCENE_PREDICTION_ENTRIES: CategoricalEntry[] = [
  { kind: "header", label: "安全虚拟预测目标" },
  {
    label: "预测框（醒目黄）",
    color: colorToCss(SAFETY_VIRTUAL_SCENE_PREDICTION_COLOR),
  },
  { kind: "header", label: "预测轨迹" },
  {
    label: "预测轨迹",
    kind: "colorbar",
    stops: SPEED_COLORBAR_STOPS,
    min: 0,
    max: SPEED_COLOR_MAX,
    unit: "m/s",
    description: "按轨迹点速度着色",
  },
  { kind: "header", label: "标签说明" },
  {
    label: "前缀  ID  类型\n距离  速度  type\ntheta  长×宽×高\n状态  跟踪时长",
    shape: "text",
    color: colorToCss(OBSTACLE_LABEL_COLOR),
  },
];

const SENSOR_FRAME_INNER_CATEGORICAL_ENTRIES: CategoricalEntry[] = [
  ...OBSTACLE_TYPE_ENTRIES.map((entry) => ({
    ...entry,
    label: `LiDAR ${entry.label}`,
  })),
  { label: "Radar 点/箭头", shape: "points", color: colorToCss(SENSOR_FRAME_RADAR_COLOR) },
  { label: "LOD（固定色）", color: colorToCss(NN_COLORS.LOD) },
  { label: "FUOD（固定色）", color: colorToCss(NN_COLORS.FUOD) },
];

const EM_CATEGORICAL_ENTRIES: CategoricalEntry[] = [
  { kind: "header", label: "目标类型" },
  ...OBSTACLE_TYPE_ENTRIES,
  { kind: "header", label: "前车模型" },
  { label: "前车牵引车", color: colorToCss(LEAD_TRACTOR_COLOR) },
  { label: "前车挂车", color: colorToCss(LEAD_TRAILER_COLOR) },
  { kind: "header", label: "运动信息" },
  {
    label: "朝向箭头",
    shape: "arrow",
    color: colorToCss(HEADING_ARROW_COLOR),
    description: "白色箭头，指向障碍物航向角",
  },
  SPEED_ARROW_ENTRY,
  { kind: "header", label: "标签说明" },
  { kind: "header", label: "# 障碍物 ID 前缀；⚠ = 安全相关障碍物" },
  {
    label: "前缀  ID  类型\n距离  速度  type\ntheta  长×宽×高",
    shape: "text",
    color: colorToCss(OBSTACLE_LABEL_COLOR),
  },
];

const OCC_CATEGORICAL_ENTRIES: CategoricalEntry[] = [
  ...OBSTACLE_TYPE_ENTRIES,
  SPEED_ARROW_ENTRY,
  {
    label: "#ID OCC\n距离 速度m/s 子类型\n跟踪时长s 尺寸 车道IDs",
    shape: "text",
    color: colorToCss(OBSTACLE_LABEL_COLOR),
  },
];

const NN_OCC_CATEGORICAL_ENTRIES: CategoricalEntry[] = [
  { kind: "header", label: "体素状态 / 类型" },
  { label: "地面体素（type 1）", color: colorToCss(NN_OCC_COLORS.ground) },
  { label: "占用体素（type 2 / occupied）", color: colorToCss(NN_OCC_COLORS.occupied) },
  { label: "空闲体素（dense state 1）", color: colorToCss(NN_OCC_COLORS.free) },
  { label: "未知体素（dense state 0）", color: colorToCss(NN_OCC_COLORS.unknown) },
  { kind: "header", label: "消息提供时优先使用表面/语义颜色" },
  { label: "路沿（surface type 3）", color: colorToCss(NN_OCC_COLORS.surface.curb) },
  { label: "墙体（surface type 4）", color: colorToCss(NN_OCC_COLORS.surface.wall) },
  { label: "植被（surface type 5）", color: colorToCss(NN_OCC_COLORS.surface.vegetation) },
  { label: "车辆（semantic id）", color: colorToCss(NN_OCC_COLORS.semantic.vehicle) },
  { label: "行人（semantic id）", color: colorToCss(NN_OCC_COLORS.semantic.pedestrian) },
  { label: "自行车/三轮车（semantic id）", color: colorToCss(NN_OCC_COLORS.semantic.bicycle) },
  { label: "锥桶（semantic id）", color: colorToCss(NN_OCC_COLORS.semantic.trafficCone) },
];

const FUSION_OCC_CATEGORICAL_ENTRIES: CategoricalEntry[] = [
  {
    label: "占用多边形",
    shape: "line",
    color: colorToCss(FUSION_OCC_POLYGON_COLOR),
  },
  {
    label: "速度箭头",
    shape: "arrow",
    color: colorToCss(FUSION_OCC_VELOCITY_COLOR),
  },
  {
    label: "ID 标签",
    shape: "text",
    color: colorToCss(FUSION_OCC_LABEL_COLOR),
  },
];

const FRONT_4D_RADAR_CATEGORICAL_ENTRIES: CategoricalEntry[] = [
  { kind: "header", label: "动静配色（相对速度 + 自车速度）" },
  {
    label: "静止目标（绝对速度 ≤ 0.5 m/s）",
    color: colorToCss(FOUR_D_RADAR_STATIC_COLOR),
    description: "所有静止图标均为红色",
  },
  {
    label: "运动目标（绝对速度 > 0.5 m/s）",
    color: colorToCss(FOUR_D_RADAR_MOVING_COLOR),
    description: "所有运动图标均为黄色",
  },
  { kind: "header", label: "空心=可穿越 / 实心=不可穿越" },
  {
    label: "可穿越（overridable/passable）：空心",
    shape: "radarPassable",
    color: colorToCss(FOUR_D_RADAR_MOVING_COLOR),
  },
  {
    label: "不可穿越：实心",
    shape: "radarSolid",
    color: colorToCss(FOUR_D_RADAR_MOVING_COLOR),
    description: "所有实心图标均为不可穿越",
  },
  { kind: "header", label: "其余类型（颜色随动静变化）" },
  {
    label: "障碍物（obstacle）：实心菱形",
    shape: "radarObstacle",
    color: colorToCss(FOUR_D_RADAR_MOVING_COLOR),
  },
  {
    label: "卡车（truck）：感知尺寸外框",
    shape: "radarBox",
    color: colorToCss(FOUR_D_RADAR_MOVING_COLOR),
    description: "按 target_length × target_width 渲染真实尺寸",
  },
  {
    label: "车辆（car）：感知尺寸外框",
    shape: "radarBox",
    color: colorToCss(FOUR_D_RADAR_MOVING_COLOR),
    description: "按 target_length × target_width 渲染真实尺寸",
  },
  {
    label: "摩托车（motorcycle）：PNC 图标",
    shape: "radarMotorcycle",
    color: colorToCss(FOUR_D_RADAR_MOVING_COLOR),
    description: "PNG billboard 贴片，屏幕尺寸恒定",
  },
  {
    label: "行人（pedestrian）：PNC 图标",
    shape: "radarPedestrian",
    color: colorToCss(FOUR_D_RADAR_MOVING_COLOR),
    description: "PNG billboard 贴片，屏幕尺寸恒定",
  },
  {
    label: "多径/其他/未知：实心圆",
    shape: "radarUnknown",
    color: colorToCss(FOUR_D_RADAR_MOVING_COLOR),
  },
  {
    ...SPEED_ARROW_ENTRY,
    label: "绝对速度箭头（仅运动目标）",
  },
  {
    label: "目标标签（4D_ID_类型_横向_纵向）",
    shape: "text",
    color: colorToCss(FOUR_D_RADAR_LABEL_COLOR),
    description: "白色世界字号标签，显示横向与纵向距离",
  },
];

// ── 匹配规则 ────────────────────────────────────────────────────────────────

const TOPIC_MATCH_RULES: TopicMatchRule[] = [
  {
    pattern: /^\/(?:v2v\/)?pnc\/safety_control$/,
    category: "PNC",
    label: "AES 虚拟目标",
    color: { kind: "single", shape: "line", color: colorToCss(AES_VIRTUAL_TARGET_COLOR) },
    description: "由 safety_control_debug 的 reserved_1 至 reserved_5 生成的目标矩形框",
  },
  {
    pattern: /^\/?perception\/nn\/occ$/i,
    category: "占用栅格",
    label: "NN OCC",
    color: { kind: "categorical", entries: NN_OCC_CATEGORICAL_ENTRIES },
    description: "NN OCC 体素；颜色按 state/type，并在消息提供时优先按 surface/semantic 着色",
  },
  {
    pattern: /^\/?perception\/nn\/fusion_occ$/i,
    category: "障碍物",
    label: "Fusion OCC",
    color: { kind: "categorical", entries: FUSION_OCC_CATEGORICAL_ENTRIES },
    description: "融合 OCC 的占用多边形、速度箭头和对象 ID 标签",
  },
  {
    pattern: /fuod|fond|foud/i,
    category: "障碍物",
    label: "FUOD",
    color: { kind: "single", color: colorToCss(NN_COLORS.FUOD) },
    description: "远距离障碍物检测",
  },
  {
    pattern: "lod",
    category: "障碍物",
    label: "LOD",
    color: { kind: "single", color: colorToCss(NN_COLORS.LOD) },
    description: "近距离障碍物检测",
  },
  {
    pattern: "fu25d",
    category: "障碍物",
    label: "FU25D",
    color: { kind: "single", color: colorToCss(NN_COLORS.FU25D) },
    description: "2.5D 障碍物检测",
  },
  {
    pattern: /\/inner\/obstacles$/i,
    category: "障碍物",
    label: "Inner Obstacles",
    color: { kind: "categorical", entries: SENSOR_FRAME_INNER_CATEGORICAL_ENTRIES },
    description: "LiDAR 按 type 着色；Radar、LOD、FUOD 使用来源固定色",
  },
  {
    pattern: /^safety_aeb_targets$/,
    category: "安全告警",
    label: "AEB-T 安全目标",
    color: {
      kind: "categorical",
      entries: [
        {
          label: "AEB-T 警示标签",
          shape: "aebText",
          color: colorToCss(AEB_LABEL_COLOR),
          description: "红色文字、白色底板、黑色描边",
        },
        { kind: "header", label: "关联 safety topic 的 em_obstacle[1]、[3]、[5]（零基）" },
      ],
    },
    description:
      "AEB-T 安全目标：红字、白底、黑色描边；以 safety topic 的零基下标 1、3、5 的 ID 关联普通 EM 障碍物",
  },
  {
    pattern: /^\/(?:slave\/)?perception\/em\/predictionleadervehicle$/,
    category: "领航车",
    label: "Lead Vehicle Model",
    color: {
      kind: "categorical",
      entries: [
        { label: "牵引车", color: colorToCss(LEAD_TRACTOR_COLOR) },
        { label: "挂车", color: colorToCss(LEAD_TRAILER_COLOR) },
      ],
    },
    description: "predictionleadervehicle topic 内的领航车、挂车与预测轨迹",
  },
  {
    pattern: /em.*obstacle|obstacle.*em/i,
    category: "障碍物",
    label: "EM",
    color: { kind: "categorical", entries: EM_CATEGORICAL_ENTRIES },
    description: "box 按 obstacle type/sub_type 使用语义色",
  },
  {
    pattern: "occ_polygons_target",
    category: "障碍物",
    label: "OCC Target Polygon",
    color: { kind: "single", color: colorToCss(OCC_TARGET_POLYGON_COLOR), shape: "line" },
    description: "RViz 目标占用多边形固定红色",
  },
  {
    pattern: /^\/(?:slave\/)?perception\/em\/inner\/occ_polygons$/i,
    category: "障碍物",
    label: "Inner OCC Polygon",
    color: { kind: "single", color: colorToCss(VOCC_POLYGON_COLOR), shape: "line" },
    description: "Inner OCC 点集多边形固定橙色；不表达 object type",
  },
  {
    pattern: /(?:^|\/)vocc_polygons?(?:\/|$)/i,
    category: "VOCC",
    label: "Polygon",
    color: { kind: "single", color: colorToCss(VOCC_POLYGON_COLOR), shape: "line" },
    description: "VOCC 占用多边形轮廓（不表达 object type）",
  },
  {
    pattern: "occ_polygons",
    category: "障碍物",
    label: "OCC Polygon",
    color: { kind: "single", color: colorToCss(OCC_POLYGON_COLOR), shape: "line" },
    description: "RViz 占用多边形固定绿色",
  },
  {
    pattern: /occ_|\/occ$/i,
    category: "障碍物",
    label: "OCC",
    useTopicLabel: true,
    color: { kind: "categorical", entries: OCC_CATEGORICAL_ENTRIES },
    description: "占用栅格障碍物，按类型着色",
  },
  {
    pattern: "front_4d_radar",
    category: "雷达",
    label: "Front 4D Radar",
    color: { kind: "categorical", entries: FRONT_4D_RADAR_CATEGORICAL_ENTRIES },
    description:
      "前向 4D 雷达按类型绘制俯视矢量图标，红/黄区分静止/运动，并展示运动速度箭头与距离标签",
  },
  {
    pattern: /(?:^|\/)avm_edge(?:\/|$)/i,
    category: "车道线",
    label: "AVM",
    color: {
      kind: "categorical",
      entries: [
        { label: "实线", shape: "line", color: colorToCss(AVM_LINE_COLOR) },
        { label: "虚线", shape: "dashedLine", color: colorToCss(AVM_LINE_COLOR) },
        { label: "路沿", shape: "line", color: colorToCss(VLD_CURB_COLOR) },
      ],
    },
    description: "仅绘制 line3d.points；普通线固定品红色，路沿使用蓝色区分",
  },
  {
    pattern: /(?:^|\/)vld(?:\/|$)/i,
    category: "车道线",
    label: "VLD",
    color: {
      kind: "categorical",
      entries: [
        { label: "实线 (type 1)", shape: "line", color: colorToCss(VLD_LINE_COLORS.WHITE) },
        {
          label: "虚线 (type 2)",
          shape: "dashedLine",
          color: colorToCss(VLD_LINE_COLORS.WHITE),
        },
        { label: "路沿 (type 9)", shape: "line", color: colorToCss(VLD_CURB_COLOR) },
        { label: "白色", shape: "line", color: colorToCss(VLD_LINE_COLORS.WHITE) },
        { label: "黄色", shape: "line", color: colorToCss(VLD_LINE_COLORS.YELLOW) },
        { label: "未知颜色", shape: "line", color: colorToCss(VLD_LINE_COLORS.UNKNOWN) },
      ],
    },
    description: "按 LaneLineColor 与 LaneLineType 绘制",
  },
  {
    pattern: /em[/_]lanes/i,
    category: "车道线",
    label: "EM Lanes",
    color: {
      kind: "categorical",
      entries: [
        { label: "左边界", shape: "line", color: colorToCss(EM_LANE_LEFT_BOUNDARY_COLOR) },
        { label: "右边界", shape: "line", color: colorToCss(EM_LANE_RIGHT_BOUNDARY_COLOR) },
        { label: "车道标线", shape: "line", color: colorToCss(EM_LANE_MARK_COLOR) },
        { label: "车道中心线", shape: "line", color: colorToCss(EM_LANE_CENTER_COLOR) },
      ],
    },
    description: "EM 车道（标线/中心线/左右边界）",
  },
  {
    pattern: "planning",
    category: "轨迹",
    label: "Planning",
    color: {
      kind: "categorical",
      entries: [
        { label: "参考路径", shape: "line", color: colorToCss(PLANNING_PATH_COLOR) },
        {
          label: "执行轨迹速度",
          kind: "colorbar",
          stops: SPEED_COLORBAR_STOPS,
          min: 0,
          max: SPEED_COLOR_MAX,
          unit: "m/s",
        },
        { label: "候选轨迹（cost 升序最多三条，附 cost 小字）", kind: "header" },
        {
          label: "候选 1 / 最低 cost（粉色，80% 不透明度，最高层）",
          shape: "line",
          color: colorToCss(CANDIDATE_TRAJECTORY_COLORS[0]),
        },
        {
          label: "候选 2（绿色，45% 不透明度）",
          shape: "line",
          color: colorToCss(CANDIDATE_TRAJECTORY_COLORS[1]),
        },
        {
          label: "候选 3（亮青蓝，40% 不透明度）",
          shape: "line",
          color: colorToCss(CANDIDATE_TRAJECTORY_COLORS[2]),
        },
        { label: "决策围栏", kind: "header" },
        { label: "STOP 停车", shape: "fence", color: colorToCss(PLANNING_DECISION_COLORS.STOP) },
        {
          label: "FOLLOW 跟车",
          shape: "fence",
          color: colorToCss(PLANNING_DECISION_COLORS.FOLLOW),
        },
        {
          label: "OVERTAKE 超车",
          shape: "fence",
          color: colorToCss(PLANNING_DECISION_COLORS.OVERTAKE),
        },
      ],
    },
    description: "规划路径 / 速度 / 决策",
  },
  {
    pattern: /^\/pnc\/safety\/virtual_scene\/prediction$/,
    category: "安全场景",
    label: "Safety Virtual Prediction",
    color: {
      kind: "categorical",
      entries: SAFETY_VIRTUAL_SCENE_PREDICTION_ENTRIES,
    },
    description: "安全虚拟场景预测障碍物；框和边线固定为醒目黄色，轨迹保留速度渐变",
  },
  {
    pattern: /\/prediction$/i,
    category: "障碍物",
    label: "Prediction",
    color: {
      kind: "categorical",
      entries: PREDICTION_CATEGORICAL_ENTRIES,
    },
    description: "预测框与预测轨迹",
  },
  {
    pattern: "track_history",
    category: "轨迹",
    label: "Track History",
    color: {
      kind: "categorical",
      entries: [
        { label: "主车历史轨迹", shape: "points", color: colorToCss(TRACK_EGO_COLOR) },
        { label: "领航车历史轨迹", shape: "points", color: colorToCss(TRACK_LEAD_COLOR) },
      ],
    },
    description: "历史轨迹离散采样点",
  },
  {
    pattern: "ref_lines",
    category: "轨迹",
    label: "Ref Lines",
    color: {
      kind: "categorical",
      entries: [
        { label: "当前车道", shape: "line", color: colorToCss(REF_LINE_CURRENT_COLOR) },
        { label: "其他车道", shape: "line", color: colorToCss(REF_LINE_OTHER_COLOR) },
        { label: "转向标识", shape: "arrow", color: colorToCss(REF_LINE_TURN_COLOR) },
      ],
    },
    description: "规划参考线",
  },
  {
    pattern: "ego_model",
    category: "自车",
    label: "Ego Model",
    color: {
      kind: "categorical",
      entries: [
        { label: "牵引车", color: colorToCss(EGO_TRACTOR_COLOR) },
        { label: "挂车", color: colorToCss(EGO_TRAILER_COLOR) },
      ],
    },
    description: "自车模型",
  },
  {
    pattern: "trailer_detection",
    category: "自车",
    label: "Trailer Detection",
    color: {
      kind: "categorical",
      entries: [
        { label: "牵引车轮廓", shape: "line", color: colorToCss(TRAILER_DETECT_HEAD_COLOR) },
        { label: "挂车轮廓", shape: "line", color: colorToCss(TRAILER_DETECT_BODY_COLOR) },
      ],
    },
    description: "挂车检测轮廓（head/body）",
  },
  {
    pattern: "nn/tlr",
    category: "交通控制",
    label: "TLR",
    color: {
      kind: "categorical",
      entries: [
        { label: "红灯", color: colorToCss(TRAFFIC_LIGHT_RED) },
        { label: "绿灯", color: colorToCss(TRAFFIC_LIGHT_GREEN) },
        { label: "黄灯", color: colorToCss(TRAFFIC_LIGHT_YELLOW) },
      ],
    },
    description: "红绿灯识别状态",
  },
  {
    pattern: "nn/tan",
    category: "交通控制",
    label: "TAN",
    color: {
      kind: "categorical",
      entries: [
        { label: "关闭", color: colorToCss(TOLL_GATE_CLOSED) },
        { label: "开启", color: colorToCss(TOLL_GATE_OPEN) },
        { label: "未知", color: colorToCss(TOLL_GATE_UNKNOWN) },
      ],
    },
    description: "闸机/抬杆状态",
  },
];

// ── 按 schemaName 判断动态着色扩展 ──────────────────────────────────────────

const SCHEMA_DYNAMIC_COLOR: Record<string, string> = {
  "sensor_msgs/PointCloud2": "按 colorMode 着色（渐变/字段/RGB）",
  "foxglove/PointCloud": "按 colorMode 着色（渐变/字段/RGB）",
  "foxglove_msgs/msg/PointCloud": "按 colorMode 着色（渐变/字段/RGB）",
  "nav_msgs/OccupancyGrid": "按 colorMode 着色（地图/代价图）",
  "nav_msgs/msg/OccupancyGrid": "按 colorMode 着色（地图/代价图）",
  "foxglove/Grid": "按 colorMode 着色（flat/gradient/colormap）",
  "foxglove_msgs/msg/Grid": "按 colorMode 着色（flat/gradient/colormap）",
  "sensor_msgs/LaserScan": "按 intensity + turbo 色图着色",
  "sensor_msgs/msg/LaserScan": "按 intensity + turbo 色图着色",
};

// ── 工具函数 ────────────────────────────────────────────────────────────────

function extractLabel(topicName: string): string {
  const parts = topicName.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? topicName;
}

// ── 核心映射函数 ────────────────────────────────────────────────────────────

export function getLegendItemForTopic(topicName: string, fallback?: TopicFallback): LegendItem {
  for (const rule of TOPIC_MATCH_RULES) {
    const matched =
      typeof rule.pattern === "string"
        ? topicName.includes(rule.pattern)
        : rule.pattern.test(topicName);
    if (matched) {
      const label = rule.useTopicLabel === true ? extractLabel(topicName) : rule.label;
      if (fallback?.color != undefined) {
        return {
          category: rule.category,
          label,
          color: { kind: "single", color: fallback.color },
          topicName,
          description: rule.description,
        };
      }
      return {
        category: rule.category,
        label,
        color: rule.color,
        topicName,
        description: rule.description,
      };
    }
  }

  if (fallback?.color != undefined) {
    return {
      category: FALLBACK_CATEGORY,
      label: extractLabel(topicName),
      color: { kind: "single", color: fallback.color },
      topicName,
    };
  }

  const ac = fallback?.actualColors;
  if (ac != undefined) {
    if (ac.length >= 2) {
      return {
        category: FALLBACK_CATEGORY,
        label: extractLabel(topicName),
        color: { kind: "blocks", colors: ac },
        topicName,
      };
    }
    return {
      category: FALLBACK_CATEGORY,
      label: extractLabel(topicName),
      color: { kind: "single", color: ac[0]! },
      topicName,
    };
  }

  if (fallback?.schemaName && SCHEMA_DYNAMIC_COLOR[fallback.schemaName] != undefined) {
    return {
      category: DYNAMIC_CATEGORY,
      label: extractLabel(topicName),
      color: { kind: "single", color: DYNAMIC_REPRESENTATIVE_COLOR },
      topicName,
      description: SCHEMA_DYNAMIC_COLOR[fallback.schemaName]!,
    };
  }

  return {
    category: FALLBACK_CATEGORY,
    label: extractLabel(topicName),
    color: { kind: "single", color: FALLBACK_COLOR },
    topicName,
  };
}

export function getLegendItemsForTopics(
  topicNames: readonly string[],
  fallbackByName?: ReadonlyMap<string, TopicFallback>,
): LegendItem[] {
  const items: LegendItem[] = [];
  for (const name of topicNames) {
    if (name === "/perception/em/predictionleadervehicle") {
      continue;
    }
    const fallback = fallbackByName?.get(name);
    items.push(getLegendItemForTopic(name, fallback));
  }
  return items;
}

export function groupLegendItemsByCategory(items: readonly LegendItem[]): [string, LegendItem[]][] {
  const map = new Map<string, LegendItem[]>();
  for (const item of items) {
    const list = map.get(item.category);
    if (list != undefined) {
      list.push(item);
    } else {
      map.set(item.category, [item]);
    }
  }
  return Array.from(map.entries());
}
