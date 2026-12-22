// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 感知 / 规划模块的语义配色集中定义。
// 转换器（messageConverters）与图例（legendTopicMap）共享同一份颜色源，
// 避免 DRY 违规——任何颜色调整只需改这一处，渲染与图例自动同步。

import type { Color } from "./markerHelpers";

// ── NN 障碍物（perception_nn_msgs）按 topic 的填充色 ────────────────────────
// 用于 nnObjectsConverter / nnBoxes3DConverter 中根据 topic 名选取主色。
// 颜色范围 0–1（与 ROS ColorRGBA 一致）。
export const NN_COLORS = {
  /** FUOD（远距离障碍物检测）：对齐 RViz 的橄榄色 */
  FUOD: { r: 0.5, g: 0.5, b: 0, a: 1 } as Color,
  /** LOD（近距离障碍物检测）：对齐 RViz 的青色 */
  LOD: { r: 0, g: 1, b: 1, a: 1 } as Color,
  /** FU25D（2.5D 障碍物检测）填充色：橙 */
  FU25D: { r: 1, g: 0.55, b: 0.1, a: 1 } as Color,
  /** 未识别 topic 的默认填充色：白 */
  DEFAULT: { r: 1, g: 1, b: 1, a: 1 } as Color,
} as const;

// NN OCC 体素颜色。NNOccupancy 与 3D 图例共用，避免体素实际颜色与图例漂移。
export const NN_OCC_COLORS = {
  ground: { r: 0.5, g: 0.5, b: 0.5, a: 1 } as Color,
  occupied: { r: 1, g: 0.35, b: 0.1, a: 1 } as Color,
  type3: { r: 1, g: 0.82, b: 0.05, a: 1 } as Color,
  type4: { r: 0.1, g: 0.85, b: 0.3, a: 1 } as Color,
  type5: { r: 0.1, g: 0.7, b: 1, a: 1 } as Color,
  type6: { r: 0.65, g: 0.25, b: 1, a: 1 } as Color,
  unknown: { r: 0.5, g: 0.5, b: 0.5, a: 1 } as Color,
  free: { r: 0.15, g: 0.55, b: 1, a: 0.3 } as Color,
  otherState: { r: 0.8, g: 0.2, b: 0.9, a: 1 } as Color,
  surface: {
    ground: { r: 0.5, g: 0.5, b: 0.5, a: 1 } as Color,
    obstacle: { r: 0.882, g: 0.376, b: 0.11, a: 1 } as Color,
    curb: { r: 1, g: 0.918, b: 0, a: 1 } as Color,
    wall: { r: 1, g: 0, b: 1, a: 1 } as Color,
    vegetation: { r: 0, g: 1, b: 0.235, a: 1 } as Color,
    other: { r: 0.627, g: 0.125, b: 0.941, a: 1 } as Color,
  },
  semantic: {
    bicycle: { r: 0, g: 0.863, b: 0.922, a: 1 } as Color,
    vehicle: { r: 0, g: 1, b: 0.235, a: 1 } as Color,
    pedestrian: { r: 1, g: 0.918, b: 0, a: 1 } as Color,
    trafficCone: { r: 0.882, g: 0.376, b: 0.11, a: 1 } as Color,
  },
} as const;

/** SensorFrameMessage Radar 点、速度箭头的固定颜色。 */
export const SENSOR_FRAME_RADAR_COLOR: Color = { r: 1, g: 0.78, b: 0.16, a: 1 };

// Fusion OCC（/perception/nn/fusion_occ）的固定颜色，使用高饱和、高对比色，
// 确保在暗色 3D 背景和半透明场景中仍然清晰可辨。
export const FUSION_OCC_POLYGON_COLOR: Color = { r: 0, g: 0.64, b: 1, a: 1 };
export const FUSION_OCC_VELOCITY_COLOR: Color = { r: 1, g: 0.35, b: 0, a: 1 };
export const FUSION_OCC_LABEL_COLOR: Color = { r: 1, g: 0.84, b: 0, a: 1 };

// ── 前向 4D 雷达目标（FrontFourDRadar 扩展）────────────────────────────────
// 静止目标红色 / 运动目标黄色，符号（可穿可越红圈、静止障碍倒三角）沿用静止红。
export const FOUR_D_RADAR_STATIC_COLOR: Color = { r: 1, g: 0, b: 0, a: 1 };
export const FOUR_D_RADAR_MOVING_COLOR: Color = { r: 1, g: 0.9, b: 0.2, a: 1 };
/** 4D 雷达目标标签文字色（白，区别于红色静止 / 黄色运动目标本体）。 */
export const FOUR_D_RADAR_LABEL_COLOR: Color = { r: 1, g: 1, b: 1, a: 0.95 };

// Prediction box 使用 topic 级固定色；EM obstacle 使用下方的类型语义色板。
export const PREDICTION_BOX_COLOR: Color = { r: 0, g: 1, b: 0, a: 1 };
// Safety virtual scene prediction 使用高亮黄，便于在危险场景测试中快速识别。
export const SAFETY_VIRTUAL_SCENE_PREDICTION_COLOR: Color = { r: 1, g: 0.84, b: 0, a: 1 };

// RViz 的 /perception/em/occ_polygons 使用绿色，目标 topic 使用红色。
export const OCC_POLYGON_COLOR: Color = { r: 0, g: 1, b: 0, a: 1 };
export const OCC_TARGET_POLYGON_COLOR: Color = { r: 1, g: 0, b: 0, a: 1 };

// ── NN/VLD/AVM 车道线（perception_nn_msgs.LaneLines）颜色 ──────────────────
// 与 LaneLineColor.msg 对齐：0=UNKNOWN，1=WHITE，2=YELLOW。
export const VLD_LINE_COLORS = {
  UNKNOWN: { r: 0.8, g: 0.8, b: 0.8, a: 1 } as Color,
  WHITE: { r: 1, g: 1, b: 1, a: 1 } as Color,
  YELLOW: { r: 1, g: 0.9, b: 0.2, a: 1 } as Color,
} as const;
export const VLD_CURB_COLOR: Color = { r: 0.15, g: 0.55, b: 1, a: 1 };
// AVM 普通车道线使用固定品红色；type=9 路沿复用 VLD_CURB_COLOR 蓝色。
export const AVM_LINE_COLOR: Color = { r: 1, g: 0.2, b: 0.8, a: 1 };

// VOCC polygon（perception_em_msgs.OccPolygons）统一使用橙色，不表达 object type。
export const VOCC_POLYGON_COLOR: Color = { r: 1, g: 0.35, b: 0.1, a: 1 };

// ── EM 车道线（perception_em_msgs.EmLanes）按 ns 的语义配色 ─────────────────
// emLanesConverter 按 ns 细分：lane_mark / lane_center / left_boundary / right_boundary
export const EM_LANE_MARK_COLOR: Color = { r: 1, g: 1, b: 1, a: 1 };
export const EM_LANE_CENTER_COLOR: Color = { r: 1, g: 0, b: 0, a: 1 };
export const EM_LANE_LEFT_BOUNDARY_COLOR: Color = { r: 1, g: 0, b: 0, a: 1 };
export const EM_LANE_RIGHT_BOUNDARY_COLOR: Color = { r: 0, g: 0, b: 1, a: 1 };

// ── 历史轨迹（TrackHistory 扩展生成的 track_history topic）──────────────────
// ego_vehicle_path 白色离散点列 / lead_vehicle_path 红色离散点列
export const TRACK_EGO_COLOR: Color = { r: 1, g: 1, b: 1, a: 1 };
export const TRACK_LEAD_COLOR: Color = { r: 1, g: 0, b: 0, a: 1 };

// ── 自车模型（EgoVehicles 扩展生成的 ego_model topic）───────────────────────
// tractor 红色 / trailer 白色
export const EGO_TRACTOR_COLOR: Color = { r: 1, g: 0, b: 0, a: 0.5 };
export const EGO_TRAILER_COLOR: Color = { r: 1, g: 1, b: 1, a: 0.4 };

// ── 领航车模型（PredictionLeadVehicles converter）───────────────────────────
// 前车牵引车 橙色 / 前车挂车 白色
export const LEAD_TRACTOR_COLOR: Color = { r: 1, g: 0.5, b: 0, a: 1 };
export const LEAD_TRAILER_COLOR: Color = { r: 1, g: 1, b: 1, a: 1 };

// ── 规划路径（planning path / prediction trajectory 基色）───────────────────
export const PLANNING_PATH_COLOR: Color = { r: 0.01, g: 0.82, b: 0.76, a: 1 };
// Cost rank: pink / green / light cyan-blue, with lower-priority candidates more transparent.
export const CANDIDATE_TRAJECTORY_COLORS = [
  { r: 1, g: 0.4, b: 0.8, a: 0.8 },
  { r: 0.3, g: 0.9, b: 0.5, a: 0.45 },
  { r: 128 / 255, g: 229 / 255, b: 1, a: 0.4 },
] as const satisfies readonly Color[];

// ── 规划决策（planning object_decision fence 按决策类型着色）────────────────
export const PLANNING_DECISION_COLORS = {
  STOP: { r: 1, g: 0.188, b: 0.188, a: 0.98 } as Color,
  FOLLOW: { r: 0.102, g: 0.816, b: 0.38, a: 0.96 } as Color,
  YIELD: { r: 1, g: 0.188, b: 0.969, a: 0.96 } as Color,
  OVERTAKE: { r: 0.188, g: 0.647, b: 1, a: 0.96 } as Color,
  NUDGE: { r: 1, g: 0.678, b: 0.188, a: 0.96 } as Color,
  DEFAULT: { r: 0.86, g: 0.92, b: 1, a: 0.9 } as Color,
} as const;

// ── 障碍物标注（obstacleConverters label / heading arrow）──────────────────
// label 文字色（黄）；朝向箭头色（白）；速度箭头按 speedToTrajectoryColor 着色
export const OBSTACLE_LABEL_COLOR: Color = { r: 1, g: 0.9, b: 0.2, a: 0.98 };
/** Safety-related AEB-T 标签文字色；converter 与 3D 图例共用。 */
export const AEB_LABEL_COLOR: Color = { r: 1, g: 0.1, b: 0.1, a: 1 };
export const HEADING_ARROW_COLOR: Color = { r: 1, g: 1, b: 1, a: 0.95 };

// ── 挂车检测（TrailerDetection converter，ns=head/body 轮廓线）──────────────
export const TRAILER_DETECT_HEAD_COLOR: Color = { r: 0, g: 0.8, b: 1, a: 1 };
export const TRAILER_DETECT_BODY_COLOR: Color = { r: 1, g: 0.5, b: 0, a: 1 };

// ── 参考线（ReferenceLines converter，ns=current_lane/other_lane/refline_turn）
export const REF_LINE_CURRENT_COLOR: Color = { r: 0.85, g: 0.34, b: 0.34, a: 1 };
export const REF_LINE_OTHER_COLOR: Color = { r: 0.56, g: 0.35, b: 0.35, a: 1 };
export const REF_LINE_TURN_COLOR: Color = { r: 1, g: 0.65, b: 0, a: 1 };

// ── AES 虚拟目标（safety_control converter，ns=aes_virtual_target）
export const AES_VIRTUAL_TARGET_COLOR: Color = { r: 0.1, g: 0.9, b: 1, a: 1 };

// ── EM 障碍物（perception_em_msgs）按 type / subType 的语义配色 ─────────────
// 对齐 Dreamview obstacleColorMapping；颜色范围 0–1。
// 图例的 palette 会从这里取色生成调色板。
export const EM_TYPE_COLORS = {
  UNKNOWN: { r: 160 / 255, g: 32 / 255, b: 240 / 255, a: 1 } as Color, // #a020f0
  UNKNOWN_MOVABLE: { r: 218 / 255, g: 112 / 255, b: 214 / 255, a: 1 } as Color, // #da70d6
  UNKNOWN_UNMOVABLE: { r: 1, g: 0, b: 1, a: 1 } as Color, // #ff00ff
  PEDESTRIAN: { r: 1, g: 234 / 255, b: 0, a: 1 } as Color, // #ffea00
  BICYCLE: { r: 0, g: 220 / 255, b: 235 / 255, a: 1 } as Color, // #00dceb
  VEHICLE: { r: 0, g: 1, b: 60 / 255, a: 1 } as Color, // #00ff3c
  TRAFFICCONE: { r: 225 / 255, g: 96 / 255, b: 28 / 255, a: 1 } as Color, // #e1601c
  DEFAULT: { r: 1, g: 0, b: 252 / 255, a: 1 } as Color, // #ff00fc
} as const;

/** 图例展示 EM 类型色时使用的有序列表（覆盖主要类型） */
export const EM_TYPE_COLOR_LIST: readonly Color[] = [
  EM_TYPE_COLORS.UNKNOWN,
  EM_TYPE_COLORS.UNKNOWN_MOVABLE,
  EM_TYPE_COLORS.UNKNOWN_UNMOVABLE,
  EM_TYPE_COLORS.PEDESTRIAN,
  EM_TYPE_COLORS.BICYCLE,
  EM_TYPE_COLORS.VEHICLE,
  EM_TYPE_COLORS.TRAFFICCONE,
];

// ── 速度渐变色（planning / prediction 轨迹）─────────────────────────────────
// speedToTrajectoryColor 使用的色带，从低速（红）到高速（蓝）渐变。
// 图例的 gradient 会取若干采样点展示渐变效果。
export const SPEED_COLOR_MAX = 28;

/** 从 TRAJ_COLOR_BAR 采样 n 个代表色，用于图例渐变展示 */
export const SPEED_GRADIENT_SAMPLES: readonly Color[] = [
  { r: 145 / 255, g: 0, b: 0, a: 1 }, // 低速：暗红
  { r: 1, g: 0.5, b: 0, a: 1 }, // 中低速：橙
  { r: 1, g: 1, b: 0, a: 1 }, // 中速：黄
  { r: 0, g: 1, b: 1, a: 1 }, // 中高速：青
  { r: 0, g: 0, b: 145 / 255, a: 1 }, // 高速：暗蓝
];

// ── 工具：Color → CSS rgba 字符串 ────────────────────────────────────────────
/** 将 ROS ColorRGBA（0-1 范围）转换为 CSS rgb 字符串（不透明基色） */
export function colorToCss(c: Color): string {
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  return `rgb(${r}, ${g}, ${b})`;
}

/** 将多个 Color 转换为 CSS 渐变字符串（用于图例 gradient 色块） */
export function colorsToCssGradient(colors: readonly Color[]): string {
  return `linear-gradient(90deg, ${colors.map(colorToCss).join(", ")})`;
}
