// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 车道线 / 路径 / 轨迹 → visualization_msgs.msg.MarkerArray（按 ns 细分显隐）
// 定位类 → foxglove.LocationFix / PoseInFrame（保持不变）
//
// planning_msgs.msg.Planning          → MarkerArray (path / traj / parking_space / planning_info / obstacle)
// perception_nn_msgs.msg.LaneLines    → MarkerArray (lane / label)
// perception_nn_msgs.msg.Trajectory   → MarkerArray (trajectory)
// perception_em_msgs.msg.EmLanes      → MarkerArray (lane_mark / emergency_lane / lane_center / boundary / label)
// viewlane_msgs.msg.ViewLaneInfo      → MarkerArray (lane / center)
// localization_msgs.msg.LocalLocalizeResult → foxglove.PoseInFrame

import type { RegisterMessageConverterArgs } from "@lichtblick/suite";
import { getEffectiveEventTime } from "@lichtblick/suite-base/util/messageTime";
import { timePolicy } from "@lichtblick/suite-base/util/timePolicy";

import {
  AVM_LINE_COLOR,
  CANDIDATE_TRAJECTORY_COLORS,
  EM_LANE_CENTER_COLOR,
  EM_LANE_LEFT_BOUNDARY_COLOR,
  EM_LANE_MARK_COLOR,
  EM_LANE_RIGHT_BOUNDARY_COLOR,
  PLANNING_DECISION_COLORS,
  PLANNING_PATH_COLOR,
  VLD_CURB_COLOR,
  VLD_LINE_COLORS,
} from "./colors";
import { normalizeVehicleFrameId } from "./coordinateFrames";
import {
  type Color,
  type Obj,
  type Vec3,
  MARKER_LINE_STRIP,
  MARKER_SPHERE_LIST,
  RIBBON_LINE_MESH_RESOURCE,
  makeBoxEdges,
  makeCube,
  makeDelete,
  makeDeleteAll,
  makeDashedLineStrip,
  makeHeader,
  makeLineList,
  makeLineLoop,
  makeLineStrip,
  makeMeshResource,
  makeText,
  makeTriangleList,
  makeWideLineStrip,
  speedToTrajectoryColor,
  withAlpha,
  yawToQuat,
} from "./markerHelpers";
import { findPerceptionObstacleForDecision } from "./obstacleDecisionCache";
import iconChangeLaneLeft from "../assets/dreamview/decision/change-lane-left.png";
import iconChangeLaneRight from "../assets/dreamview/decision/change-lane-right.png";
import iconReasonDestination from "../assets/dreamview/decision/destination.png";
import iconReasonEmergency from "../assets/dreamview/decision/emergency.png";
import fenceMainStop from "../assets/dreamview/decision/fence-main-stop.png";
import fenceObjectFollow from "../assets/dreamview/decision/fence-object-follow.png";
import fenceObjectOvertake from "../assets/dreamview/decision/fence-object-overtake.png";
import fenceObjectStop from "../assets/dreamview/decision/fence-object-stop.png";
import fenceObjectYield from "../assets/dreamview/decision/fence-object-yield.png";
import iconMainStop from "../assets/dreamview/decision/main-stop.png";
import iconObjectFollow from "../assets/dreamview/decision/object-follow.png";
import iconObjectOvertake from "../assets/dreamview/decision/object-overtake.png";
import iconObjectStop from "../assets/dreamview/decision/object-stop.png";
import iconObjectYield from "../assets/dreamview/decision/object-yield.png";
import iconReasonObstacle from "../assets/dreamview/decision/obstacle.png";
import iconReasonPullover from "../assets/dreamview/decision/pullover.png";

// ── 车道线类型枚举 (perception_nn_msgs/LaneLineType.proto) ───────────────
const LANE_LINE_TYPE_NAMES: Record<number, string> = {
  0: "UNKNOWN",
  1: "SOLID",
  2: "DASHED",
  3: "DOUBLE_SOLID",
  4: "DOUBLE_DASHED",
  5: "L_DASHED_R_SOLID",
  6: "L_SOLID_R_DASHED",
  7: "DW_DY_SOLID",
  8: "DW_DY_DASHED",
  9: "CURB",
};

const EM_LANE_DASH_STYLE = { dashLength: 1.2, gapLength: 0.8 };
const PERCEPTION_LANE_LABEL_FONT_SIZE = 12;
const STOP_LINE_MARK_NS = "stop_line";
const STOP_LINE_INFO_NS = "stop_line_info";
const TRAFFIC_LIGHT_ANCHOR_NS = "traffic_light_anchor";
const TOLL_GATE_ANCHOR_NS = "toll_gate_anchor";
const STOP_LINE_TEXT = "STOP_LINE";
const ROADMARK_TYPE_STOP_LINE = 5;
const ROADMARK_TYPE_TOLL_STOP_LINE = 301;
const STOP_LINE_MARK_HEIGHT = 0.1;
const HIDDEN_ANCHOR_ALPHA = 0;
const NN_LANE_DASH_STYLE = { dashLength: 1.2, gapLength: 0.8 };
const NN_LANE_DASHED_TYPES = new Set([2, 4, 8]);
const NN_LANE_LINE_WIDTH_SCALE = 0.65;
const NN_LANE_CURB_WIDTH_SCALE = 0.85;
const PLANNING_TRAJECTORY_WIDTH = 1.3;
const PLANNING_TRAJECTORY_ALPHA = 0.5;

function getLaneLineTypeName(type: number): string {
  return LANE_LINE_TYPE_NAMES[type] ?? `TYPE_${type}`;
}

// ── 车道线颜色枚举 (perception_nn_msgs/LaneLineColor.proto) ───────────────
const NN_LANE_LINE_COLOR_NAMES: Record<number, string> = {
  0: "UNKNOWN",
  1: "WHITE",
  2: "YELLOW",
};

function getNnLaneLineColorName(color: number): string {
  return NN_LANE_LINE_COLOR_NAMES[color] ?? `COLOR_${color}`;
}

// 车道线颜色枚举 → 渲染色
function nnLaneRenderColor(color: number): Color {
  switch (color) {
    case 2:
      return VLD_LINE_COLORS.YELLOW;
    case 1:
      return VLD_LINE_COLORS.WHITE;
    default:
      return VLD_LINE_COLORS.UNKNOWN;
  }
}

function isVldTopic(topic: string): boolean {
  return /(?:^|\/)vld(?:\/|$)/i.test(topic);
}

function isAvmEdgeTopic(topic: string): boolean {
  return /(?:^|\/)avm_edge(?:\/|$)/i.test(topic);
}

function nnSpecialLaneLineWidth(lineType: number, width: number): number {
  return lineType === 9 ? width * NN_LANE_CURB_WIDTH_SCALE : width * NN_LANE_LINE_WIDTH_SCALE;
}

// ── 从 proto 嵌套消息中提取枚举数值 ─────────────────────────────────────────
function extractEnumValue(raw: unknown, innerKey: string): number {
  if (typeof raw === "number") {
    return raw;
  }
  if (raw != undefined && typeof raw === "object") {
    const val = (raw as Obj)[innerKey];
    if (typeof val === "number") {
      return val;
    }
  }
  return 0;
}

function sampleNnLineCurve(lineCurve: Obj | undefined, sampleCount = 24): Vec3[] {
  const curve = (lineCurve?.curve as number[] | undefined) ?? [];
  const xmin = (lineCurve?.xmin as number) ?? 0;
  const xmax = (lineCurve?.xmax as number) ?? xmin;
  if (curve.length === 0 || xmax <= xmin || sampleCount < 2) {
    return [];
  }

  const step = (xmax - xmin) / (sampleCount - 1);
  const points: Vec3[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const x = xmin + i * step;
    let y = 0;
    curve.forEach((coefficient, degree) => {
      y += coefficient * x ** degree;
    });
    points.push({ x, y, z: 0 });
  }
  return points;
}

function getLanePositionName(position: number): string {
  switch (position) {
    case -1:
      return "EGO_L";
    case 1:
      return "EGO_R";
    case -2:
      return "ADJ_L";
    case 2:
      return "ADJ_R";
    case -3:
      return "THIRD_L";
    case 3:
      return "THIRD_R";
    case -5:
      return "CURB_L";
    case 5:
      return "CURB_R";
    default:
      return `POS_${position}`;
  }
}

function lanePriorityStyle(position: number): { alpha: number; width: number; label: boolean } {
  switch (Math.abs(position)) {
    case 1:
      return { alpha: 1, width: 0.48, label: true };
    case 2:
      return { alpha: 1, width: 0.43, label: true };
    case 3:
      return { alpha: 1, width: 0.41, label: false };
    case 5:
      return { alpha: 1, width: 0.44, label: false };
    default:
      return { alpha: 1, width: 0.4, label: false };
  }
}

type Point2 = { x: number; y: number };

function toPoint2List(points: Obj[] | undefined): Point2[] {
  if (!points) {
    return [];
  }
  const result: Point2[] = [];
  for (const source of points) {
    const x = Number(source.x ?? 0);
    const y = Number(source.y ?? 0);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      result.push({ x, y });
    }
  }
  return result;
}

function downsampleCenterLinePoints(points: readonly Point2[], minDistance: number): Point2[] {
  const sampled: Point2[] = [];

  for (const point of points) {
    if (sampled.length === 0) {
      sampled.push(point);
      continue;
    }

    const last = sampled[sampled.length - 1]!;
    if (Math.hypot(point.x - last.x, point.y - last.y) > minDistance) {
      sampled.push(point);
    }
  }

  return sampled;
}

function sampleCenterCurve(curve: Obj | undefined): Point2[] {
  if (!curve) {
    return [];
  }

  const c0 = Number(curve.c0 ?? 0);
  const c1 = Number(curve.c1 ?? 0);
  const c2 = Number(curve.c2 ?? 0);
  const c3 = Number(curve.c3 ?? 0);
  const start = Number(curve.start ?? 0);
  const end = Number(curve.end ?? 0);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return [];
  }

  const step = 0.5;
  const sampleCount = Math.floor((end - start) / step);
  const points: Point2[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const x = start + i * step;
    const y = c0 + c1 * x + c2 * x * x + c3 * x * x * x;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      points.push({ x, y });
    }
  }
  return points;
}

function sampleLaneCurve(curve: Obj | undefined): Vec3[] {
  const points = sampleCenterCurve(curve);
  const result = new Array<Vec3>(points.length);
  for (let i = 0; i < points.length; i++) {
    const point = points[i]!;
    result[i] = { x: point.x, y: point.y, z: 0 };
  }
  return result;
}

function toLanePoints(points: Obj[] | undefined, curve: Obj | undefined): Vec3[] {
  if (!points || points.length === 0) {
    return sampleLaneCurve(curve);
  }

  // Convert and downsample in one pass. The previous map + slice path allocated two full
  // intermediate arrays for every lane update even though most source points were discarded.
  const sampled: Vec3[] = [];
  for (const source of points) {
    const point = {
      x: Number(source.x ?? 0),
      y: Number(source.y ?? 0),
      z: Number(source.z ?? 0),
    };
    const last = sampled[sampled.length - 1];
    if (last == undefined || Math.hypot(point.x - last.x, point.y - last.y) > 5) {
      sampled.push(point);
    }
  }
  return sampled;
}

function getLaneCenterLinePoints(info: Obj): Point2[] {
  const ptsCenter = toPoint2List(info.pts_center as Obj[] | undefined);
  if (ptsCenter.length > 0) {
    return downsampleCenterLinePoints(ptsCenter, 5);
  }

  return sampleCenterCurve(info.curve_center as Obj | undefined);
}

function projectPointOntoPolyline(
  points: readonly Point2[],
  target: Point2,
): { position: Point2; heading: number } | undefined {
  let bestDistanceSq = Number.POSITIVE_INFINITY;
  let bestPosition: Point2 | undefined;
  let bestHeading = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i]!;
    const end = points[i + 1]!;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-9) {
      continue;
    }

    const t = Math.min(
      1,
      Math.max(0, ((target.x - start.x) * dx + (target.y - start.y) * dy) / lenSq),
    );
    const px = start.x + dx * t;
    const py = start.y + dy * t;
    const distSq = (target.x - px) * (target.x - px) + (target.y - py) * (target.y - py);
    if (distSq < bestDistanceSq) {
      bestDistanceSq = distSq;
      bestPosition = { x: px, y: py };
      bestHeading = Math.atan2(dy, dx);
    }
  }

  if (!bestPosition) {
    return undefined;
  }
  return { position: bestPosition, heading: bestHeading };
}

function pushStopLineMarkers(markers: Obj[], header: Obj, idBase: number, info: Obj): number {
  let nextId = idBase;
  const roadmarkId = Number(info.roadmark_id ?? 0);
  const roadmarkType = Number(info.roadmark_type ?? 0);
  if (
    roadmarkId === 0 ||
    (roadmarkType !== ROADMARK_TYPE_STOP_LINE && roadmarkType !== ROADMARK_TYPE_TOLL_STOP_LINE)
  ) {
    return idBase;
  }

  const centerLinePoints = getLaneCenterLinePoints(info);
  if (centerLinePoints.length < 2) {
    return idBase;
  }

  const markCenter = (info.mark_center as Obj | undefined) ?? {};
  const projection = projectPointOntoPolyline(centerLinePoints, {
    x: Number(markCenter.x ?? 0),
    y: Number(markCenter.y ?? 0),
  });
  if (!projection) {
    return idBase;
  }

  const width = Number(info.width ?? 1);
  const stopLineWidth = Number.isFinite(width) && width > 0 ? width : 1;
  const laneId = Number(info.lane_id ?? 0);
  const hdLaneIds = ((info.hdmap_lane_data as Obj[] | undefined) ?? [])
    .map((section) => Number(section.lane_id ?? 0))
    .filter((currentLaneId) => Number.isFinite(currentLaneId) && currentLaneId !== 0);
  markers.push(
    makeCube(
      STOP_LINE_MARK_NS,
      nextId++,
      header,
      projection.position.x,
      projection.position.y,
      0,
      0.3,
      stopLineWidth,
      STOP_LINE_MARK_HEIGHT,
      projection.heading,
      { r: 1, g: 1, b: 1, a: 1 },
    ),
  );
  if (roadmarkType === ROADMARK_TYPE_STOP_LINE) {
    markers.push(
      makeHiddenAnchorMarker(
        TRAFFIC_LIGHT_ANCHOR_NS,
        nextId++,
        header,
        projection.position.x,
        projection.position.y,
        stopLineWidth,
        projection.heading,
        `lane=${laneId};hd=${hdLaneIds.join(",")}`,
      ),
    );
  } else {
    markers.push(
      makeHiddenAnchorMarker(
        TOLL_GATE_ANCHOR_NS,
        nextId++,
        header,
        projection.position.x,
        projection.position.y,
        stopLineWidth,
        projection.heading,
        `lane=${laneId}`,
      ),
    );
  }
  markers.push({
    header,
    ns: STOP_LINE_INFO_NS,
    id: nextId++,
    type: 9,
    action: 0,
    pose: {
      position: {
        x: Number(markCenter.x ?? projection.position.x),
        y: Number(markCenter.y ?? projection.position.y),
        z: 0,
      },
      orientation: yawToQuat(0),
    },
    scale: { x: 0.1, y: 1, z: 1 },
    color: { r: 1, g: 1, b: 1, a: 0.4 },
    points: [],
    colors: [],
    lifetime: undefined,
    frame_locked: false,
    texture_resource: "",
    texture: undefined,
    text: STOP_LINE_TEXT,
    mesh_resource: "",
    mesh_file: undefined,
    mesh_use_embedded_materials: false,
  });
  return nextId;
}

function makeHiddenAnchorMarker(
  ns: string,
  id: number,
  header: Obj,
  x: number,
  y: number,
  width: number,
  yaw: number,
  text: string,
): Obj {
  const marker = makeCube(ns, id, header, x, y, 0, 0.01, width, 0.01, yaw, {
    r: 1,
    g: 1,
    b: 1,
    a: HIDDEN_ANCHOR_ALPHA,
  });
  marker.text = text;
  return marker;
}

function getPlanningDecisionStyle(decisionType: number): { label: string; color: Color } {
  switch (decisionType) {
    case 1:
      return { label: "STOP", color: PLANNING_DECISION_COLORS.STOP };
    case 2:
      return { label: "FOLLOW", color: PLANNING_DECISION_COLORS.FOLLOW };
    case 3:
      return { label: "YIELD", color: PLANNING_DECISION_COLORS.YIELD };
    case 4:
      return { label: "OVERTAKE", color: PLANNING_DECISION_COLORS.OVERTAKE };
    case 5:
      return { label: "NUDGE", color: PLANNING_DECISION_COLORS.NUDGE };
    default:
      return { label: `DEC-${decisionType}`, color: PLANNING_DECISION_COLORS.DEFAULT };
  }
}

function getPlanningDecisionImages(
  decisionType: number,
): { fence: string; icon: string } | undefined {
  switch (decisionType) {
    case 1:
      return { fence: fenceObjectStop, icon: iconObjectStop };
    case 2:
      return { fence: fenceObjectFollow, icon: iconObjectFollow };
    case 3:
      return { fence: fenceObjectYield, icon: iconObjectYield };
    case 4:
      return { fence: fenceObjectOvertake, icon: iconObjectOvertake };
    default:
      return undefined;
  }
}

function colorChannelTo255(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 255);
}

function encodeSvgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function getFallbackDecisionBadgeResource(decisionStyle: { label: string; color: Color }): string {
  const r = colorChannelTo255(decisionStyle.color.r);
  const g = colorChannelTo255(decisionStyle.color.g);
  const b = colorChannelTo255(decisionStyle.color.b);
  const border = `rgba(255,255,255,0.96)`;
  const fill = `rgba(${r},${g},${b},0.28)`;
  const accent = `rgba(${r},${g},${b},0.96)`;

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
      <rect x="10" y="10" width="44" height="44" rx="7" fill="${fill}" stroke="${border}" stroke-width="3"/>
      <polygon points="32,16 48,32 32,48 16,32" fill="none" stroke="${accent}" stroke-width="3.5" stroke-linejoin="round"/>
    </svg>
  `.trim();

  return `${encodeSvgDataUri(svg)}#billboard`;
}

// Billboard icon size is carried through marker.scale and interpreted as CSS pixels.
const PLANNING_DECISION_ICON_PIXEL_SIZE = 18;
const MAIN_DECISION_NS = "main_decision";
const OBJECT_DECISION_NS = "object_decision";
const DECISION_FENCE_THICKNESS = 0.35;
const DECISION_FENCE_WIDTH = 11.625;
const DECISION_FENCE_HEIGHT = 3;
const DECISION_LINK_Z_LIFT = 0.45;
const VISIBLE_OBJECT_DECISION_TYPES = new Set([1, 2, 4]);
const planningMarkerIdentitiesByTopic = new Map<string, Map<string, { ns: string; id: number }>>();

type MainDecisionStopVisual = {
  label: string;
  reasonIcon?: string;
};

type MainDecisionChangeVisual = {
  label: string;
  icon?: string;
};

function getMainDecisionHeading(
  trajectoryPoints: Obj[] | undefined,
  pathPoints: Obj[] | undefined,
): number {
  const trajPoint = trajectoryPoints?.[0]?.path_point as Obj | undefined;
  const trajTheta = trajPoint?.theta;
  if (typeof trajTheta === "number") {
    return trajTheta;
  }

  const pathTheta = pathPoints?.[0]?.theta;
  return typeof pathTheta === "number" ? pathTheta : 0;
}

function getMainDecisionStopVisual(msg: Obj): MainDecisionStopVisual | undefined {
  const estop = (msg.estop as Obj | undefined) ?? {};
  if ((estop.is_estop as boolean | undefined) === true) {
    return { label: "E-STOP", reasonIcon: iconReasonEmergency };
  }
  if ((msg.reach_destination_stop as boolean | undefined) === true) {
    return { label: "DESTINATION STOP", reasonIcon: iconReasonDestination };
  }
  if ((msg.pull_over_hold_req as boolean | undefined) === true) {
    return { label: "PULL OVER", reasonIcon: iconReasonPullover };
  }
  if ((msg.temporary_stop_request as boolean | undefined) === true) {
    return { label: "TEMP STOP", reasonIcon: iconReasonObstacle };
  }
  return undefined;
}

function getMainDecisionDirection(msg: Obj): "LEFT" | "RIGHT" | undefined {
  const lateralShift = (msg.lateral_shift_obstacle as Obj | undefined) ?? {};
  const shiftDirection = (lateralShift.direction as number | undefined) ?? 0;
  if (shiftDirection === 1) {
    return "LEFT";
  }
  if (shiftDirection === 2) {
    return "RIGHT";
  }

  const laneChangeStatus = (msg.lane_change_status as Obj | undefined) ?? {};
  const laneChangeTurnSignal =
    (laneChangeStatus.turn_signal as number | undefined) ??
    (msg.turn_signal as number | undefined) ??
    0;
  if (laneChangeTurnSignal === 1) {
    return "LEFT";
  }
  if (laneChangeTurnSignal === 2) {
    return "RIGHT";
  }
  return undefined;
}

function getMainDecisionChangeVisual(msg: Obj): MainDecisionChangeVisual | undefined {
  const laneChangeStatus = (msg.lane_change_status as Obj | undefined) ?? {};
  const laneChangeState = laneChangeStatus.status ?? 0;
  const direction = getMainDecisionDirection(msg);
  const directionalIcon =
    direction === "LEFT"
      ? iconChangeLaneLeft
      : direction === "RIGHT"
        ? iconChangeLaneRight
        : undefined;

  if (laneChangeState === "LANE_CHANGE_PREPARE" || laneChangeState === 2) {
    return {
      label: direction ? `CHANGE ${direction} PREPARE` : "LANE CHANGE PREPARE",
      icon: directionalIcon,
    };
  }
  if (laneChangeState === "LANE_CHANGE" || laneChangeState === 3) {
    return {
      label: direction ? `CHANGE ${direction}` : "LANE CHANGE",
      icon: directionalIcon,
    };
  }

  const lateralShift = (msg.lateral_shift_obstacle as Obj | undefined) ?? {};
  const shiftDirection = (lateralShift.direction as number | undefined) ?? 0;
  if (shiftDirection === 1 || shiftDirection === 2) {
    return {
      label: shiftDirection === 1 ? "SHIFT LEFT" : "SHIFT RIGHT",
      icon: directionalIcon,
    };
  }

  return undefined;
}

function rotateAround(origin: Vec3, yaw: number, dx: number, dy: number, dz = 0): Vec3 {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return {
    x: origin.x + dx * cos - dy * sin,
    y: origin.y + dx * sin + dy * cos,
    z: origin.z + dz,
  };
}

function buildVerticalPanelOutline(
  origin: Vec3,
  heading: number,
  width: number,
  height: number,
): Vec3[] {
  const halfWidth = width * 0.5;
  return [
    rotateAround(origin, heading, 0, halfWidth, 0),
    rotateAround(origin, heading, 0, -halfWidth, 0),
    rotateAround(origin, heading, 0, -halfWidth, height),
    rotateAround(origin, heading, 0, halfWidth, height),
  ];
}

function buildVerticalPanelTriangles(
  origin: Vec3,
  heading: number,
  width: number,
  height: number,
): Vec3[] {
  const panel = buildVerticalPanelOutline(origin, heading, width, height);
  const bottomLeft = panel[0]!;
  const bottomRight = panel[1]!;
  const topRight = panel[2]!;
  const topLeft = panel[3]!;
  return [bottomLeft, bottomRight, topRight, bottomLeft, topRight, topLeft];
}

function buildDashedSegments(from: Vec3, to: Vec3, dashLength = 0.8, gapLength = 0.5): Vec3[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dy, dz);
  if (length <= dashLength) {
    return [from, to];
  }

  const ux = dx / length;
  const uy = dy / length;
  const uz = dz / length;
  const points: Vec3[] = [];
  let traveled = 0;
  while (traveled < length) {
    const dashStart = traveled;
    const dashEnd = Math.min(length, traveled + dashLength);
    points.push(
      {
        x: from.x + ux * dashStart,
        y: from.y + uy * dashStart,
        z: from.z + uz * dashStart,
      },
      {
        x: from.x + ux * dashEnd,
        y: from.y + uy * dashEnd,
        z: from.z + uz * dashEnd,
      },
    );
    traveled += dashLength + gapLength;
  }
  return points;
}

function pushMainDecisionStop(
  markers: Obj[],
  header: Obj,
  heading: number,
  visual: MainDecisionStopVisual,
): void {
  const fenceBase = { x: 0, y: 0, z: 0.05 };
  const fenceCenter = { x: 0, y: 0, z: 1.55 };
  const iconCenter = rotateAround({ x: 0, y: 0, z: 0.05 }, heading, 0, 3, 3.55);
  const reasonCenter = rotateAround({ x: 0, y: 0, z: 0.05 }, heading, 0, 4.2, 3.55);
  const labelCenter = rotateAround({ x: 0, y: 0, z: 0.05 }, heading, 0, 5.3, 3.5);

  markers.push(
    makeCube(
      MAIN_DECISION_NS,
      3998,
      header,
      fenceBase.x,
      fenceBase.y,
      fenceBase.z,
      DECISION_FENCE_THICKNESS,
      DECISION_FENCE_WIDTH,
      DECISION_FENCE_HEIGHT,
      heading,
      { r: 1, g: 0.24, b: 0.24, a: 0.18 },
    ),
  );
  markers.push(
    makeBoxEdges(
      MAIN_DECISION_NS,
      3999,
      header,
      fenceBase.x,
      fenceBase.y,
      fenceBase.z,
      DECISION_FENCE_THICKNESS,
      DECISION_FENCE_WIDTH,
      DECISION_FENCE_HEIGHT,
      heading,
      { r: 1, g: 0.36, b: 0.36, a: 0.88 },
      0.05,
    ),
  );
  markers.push(
    makeMeshResource(
      MAIN_DECISION_NS,
      4000,
      header,
      fenceCenter.x,
      fenceCenter.y,
      fenceCenter.z,
      heading,
      { x: 1, y: DECISION_FENCE_WIDTH, z: DECISION_FENCE_HEIGHT },
      fenceMainStop,
    ),
  );
  markers.push(
    makeMeshResource(
      MAIN_DECISION_NS,
      4001,
      header,
      iconCenter.x,
      iconCenter.y,
      iconCenter.z,
      heading,
      {
        x: PLANNING_DECISION_ICON_PIXEL_SIZE,
        y: PLANNING_DECISION_ICON_PIXEL_SIZE,
        z: PLANNING_DECISION_ICON_PIXEL_SIZE,
      },
      `${iconMainStop}#billboard`,
    ),
  );
  if (visual.reasonIcon) {
    markers.push(
      makeMeshResource(
        MAIN_DECISION_NS,
        4002,
        header,
        reasonCenter.x,
        reasonCenter.y,
        reasonCenter.z,
        heading,
        {
          x: PLANNING_DECISION_ICON_PIXEL_SIZE,
          y: PLANNING_DECISION_ICON_PIXEL_SIZE,
          z: PLANNING_DECISION_ICON_PIXEL_SIZE,
        },
        `${visual.reasonIcon}#billboard`,
      ),
    );
  }
  markers.push(
    makeText(
      MAIN_DECISION_NS,
      4003,
      header,
      labelCenter.x,
      labelCenter.y,
      labelCenter.z,
      visual.label,
      { r: 1, g: 0.97, b: 0.9, a: 0.96 },
      0.38,
    ),
  );
}

function pushMainDecisionChange(
  markers: Obj[],
  header: Obj,
  heading: number,
  visual: MainDecisionChangeVisual,
): void {
  const iconCenter = rotateAround({ x: 0, y: 0, z: 0.05 }, heading, 1.0, 2.8, 2.75);
  const labelCenter = rotateAround({ x: 0, y: 0, z: 0.05 }, heading, 1.8, 3.7, 2.75);

  if (visual.icon) {
    markers.push(
      makeMeshResource(
        MAIN_DECISION_NS,
        4010,
        header,
        iconCenter.x,
        iconCenter.y,
        iconCenter.z,
        heading,
        {
          x: PLANNING_DECISION_ICON_PIXEL_SIZE,
          y: PLANNING_DECISION_ICON_PIXEL_SIZE,
          z: PLANNING_DECISION_ICON_PIXEL_SIZE,
        },
        `${visual.icon}#billboard`,
      ),
    );
  }

  markers.push(
    makeText(
      MAIN_DECISION_NS,
      4011,
      header,
      labelCenter.x,
      labelCenter.y,
      labelCenter.z,
      visual.label,
      { r: 0.76, g: 0.9, b: 1, a: 0.96 },
      0.32,
    ),
  );
}

// ── planning_msgs.msg.Planning → MarkerArray ─────────────────────────────────
// ns="path"(LINE_STRIP) / "path_anchor"(SPHERE_LIST) / "traj"(LINE_STRIP)
// / "candidate_traj"(LINE_STRIP, up to 3 ranked by ascending cost)
// / "planning_info"(TEXT) / "main_decision"(ego-level decision bundle)
// / "object_decision"(obstacle decision bundle)

const SCENARIO_TYPE_NAMES: Record<number, string> = {
  0: "LANE_FOLLOW",
  1: "EMERGENCY_PULL_OVER",
  2: "EMERGENCY_STOP",
  3: "RAMP",
  4: "PLATOON",
  5: "VEHICLE_FOLLOW",
  6: "PLATOON_TOLL_GATE",
};
const STAGE_TYPE_NAMES: Record<number, string> = {
  0: "NO_STAGE",
  1: "LANE_FOLLOW_DEFAULT_STAGE",
  2: "RAMP_DEFAULT_STAGE",
  3: "PLATOON_FOLLOW_STAGE",
  4: "PLATOON_AUTONOMOUS_FOLLOW_STAGE",
  5: "VEHICLE_FOLLOW_STAGE",
  6: "EMERGENCY_PULL_OVER_LANE_CHANGE",
  7: "EMERGENCY_PULL_OVER_SLOW_DOWN",
  8: "EMERGENCY_PULL_OVER_APPROACH",
  9: "EMERGENCY_PULL_OVER_STANDBY",
  10: "EMERGENCY_STOP_RECENTER",
  11: "EMERGENCY_STOP_APPROACH",
  12: "EMERGENCY_STOP_STANDBY",
  13: "TOLL_GATE_CREEP_STAGE",
  14: "TOLL_GATE_STOP_STAGE",
  20: "EMERGENCY_PULL_OVER_LANE_CHANGE",
  21: "EMERGENCY_PULL_OVER_SLOW_DOWN",
  22: "EMERGENCY_PULL_OVER_APPROACH",
  23: "EMERGENCY_PULL_OVER_STANDBY",
  30: "EMERGENCY_STOP_RECENTER",
  31: "EMERGENCY_STOP_APPROACH",
  32: "EMERGENCY_STOP_STANDBY",
  33: "TOLL_GATE_CREEP_STAGE",
  34: "TOLL_GATE_STOP_STAGE",
};
function getScenarioTypeName(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  const t = Number(value ?? 0);
  return SCENARIO_TYPE_NAMES[t] ?? `SCN_${t}`;
}
function getStageTypeName(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  const t = Number(value ?? 0);
  return STAGE_TYPE_NAMES[t] ?? `STG_${t}`;
}

const CANDIDATE_TRAJECTORY_NS = "candidate_traj";
const MAX_CANDIDATE_TRAJECTORIES = CANDIDATE_TRAJECTORY_COLORS.length;
// Keep all candidates above the +1m display lift of planar lead-vehicle trajectories.
const CANDIDATE_TRAJECTORY_BASE_HEIGHT = 1.3;
const CANDIDATE_TRAJECTORY_HEIGHT_STEP = 0.1;
const CANDIDATE_COST_LABEL_HEIGHT = 0.15;
const CANDIDATE_COST_LABEL_FONT_SIZE = 14;

export const planningConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "planning_msgs.msg.Planning",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const pkgHeader = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(pkgHeader);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const markers: Obj[] = [];
    const ppts = (m.path_point as Obj[] | undefined) ?? [];
    const tpts = (m.trajectory_point as Obj[] | undefined) ?? [];
    const pathPoints = ppts.map((p) => ({
      x: (p.x as number) ?? 0,
      y: (p.y as number) ?? 0,
      z: 0,
    }));
    const trajPoints = tpts.map((tp) => {
      const pp = (tp.path_point as Obj | undefined) ?? {};
      // Keep traj slightly above path to avoid z-fighting on overlapping segments.
      return { x: (pp.x as number) ?? 0, y: (pp.y as number) ?? 0, z: 0.1 };
    });

    // 1. path_point → 较细的参考路径线 + 稀疏锚点
    if (pathPoints.length > 1) {
      markers.push(
        makeWideLineStrip("path", 1, h, pathPoints, withAlpha(PLANNING_PATH_COLOR, 0.85), 0.35),
      );

      const stride = pathPoints.length > 120 ? 12 : 8;
      const sparsePathPoints = pathPoints.filter(
        (_, index) => index % stride === 0 || index === pathPoints.length - 1,
      );
      const n = Math.max(1, sparsePathPoints.length - 1);
      markers.push({
        header: h,
        ns: "path_anchor",
        id: 1,
        type: MARKER_SPHERE_LIST,
        action: 0,
        points: sparsePathPoints,
        colors: sparsePathPoints.map((_, i) => ({
          r: 0.01 + 0.2 * (i / n),
          g: 0.82 + 0.08 * (i / n),
          b: 0.76 + 0.16 * (i / n),
          a: 0.52,
        })),
        scale: { x: 0.14, y: 0.14, z: 0.14 },
        pose: { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
        color: { r: 0, g: 0, b: 0, a: 1 },
        lifetime: null,
        frame_locked: false,
        texture_resource: "",
        texture: null,
        text: "",
        mesh_resource: "",
        mesh_file: null,
        mesh_use_embedded_materials: false,
      });
    }

    // 2. trajectory_point → 速度渐变执行轨迹，略宽于 path 并轻微抬高避免闪动
    if (trajPoints.length > 1) {
      const speeds = tpts.map((tp) => (tp.v as number) ?? 0);
      markers.push({
        header: h,
        ns: "traj",
        id: 2,
        type: MARKER_LINE_STRIP,
        action: 0,
        points: trajPoints,
        colors: speeds.map((speed) =>
          withAlpha(speedToTrajectoryColor(speed), PLANNING_TRAJECTORY_ALPHA),
        ),
        scale: { x: PLANNING_TRAJECTORY_WIDTH, y: 0, z: 0 },
        pose: { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
        color: { r: 1, g: 1, b: 1, a: PLANNING_TRAJECTORY_ALPHA },
        lifetime: null,
        frame_locked: false,
        texture_resource: "",
        texture: null,
        text: "",
        mesh_resource: RIBBON_LINE_MESH_RESOURCE,
        mesh_file: null,
        mesh_use_embedded_materials: false,
      });
    }

    // 3. candidate_trajectory → cost 越小优先级越高；最多展示三条候选轨迹。
    const candidateTrajectories = ((m.candidate_trajectory as Obj[] | undefined) ?? [])
      .map((candidate, sourceIndex) => {
        const cost = candidate.cost;
        const points = ((candidate.trajectory_point as Obj[] | undefined) ?? []).flatMap(
          (point) => {
            const pathPoint = (point.path_point as Obj | undefined) ?? {};
            const x = pathPoint.x;
            const y = pathPoint.y;
            if (
              typeof x !== "number" ||
              !Number.isFinite(x) ||
              typeof y !== "number" ||
              !Number.isFinite(y)
            ) {
              return [];
            }
            return [{ x, y, z: CANDIDATE_TRAJECTORY_BASE_HEIGHT }];
          },
        );
        return {
          cost: typeof cost === "number" && Number.isFinite(cost) ? cost : Number.POSITIVE_INFINITY,
          points,
          sourceIndex,
        };
      })
      .filter((candidate) => candidate.points.length > 1)
      .sort((a, b) => (a.cost === b.cost ? a.sourceIndex - b.sourceIndex : a.cost - b.cost))
      .slice(0, MAX_CANDIDATE_TRAJECTORIES);

    const finiteCandidateCosts = candidateTrajectories
      .map((candidate) => candidate.cost)
      .filter(Number.isFinite);
    const minCandidateCost = Math.min(...finiteCandidateCosts);
    const maxCandidateCost = Math.max(...finiteCandidateCosts);

    candidateTrajectories.forEach((candidate, rank) => {
      const importance = !Number.isFinite(candidate.cost)
        ? 0
        : maxCandidateCost === minCandidateCost
          ? 1
          : 1 - (candidate.cost - minCandidateCost) / (maxCandidateCost - minCandidateCost);
      const color = CANDIDATE_TRAJECTORY_COLORS[rank]!;
      // Draw the most important candidate above overlapping lower-priority lines.
      const trajectoryHeight =
        CANDIDATE_TRAJECTORY_BASE_HEIGHT +
        (MAX_CANDIDATE_TRAJECTORIES - 1 - rank) * CANDIDATE_TRAJECTORY_HEIGHT_STEP;
      for (const point of candidate.points) {
        point.z = trajectoryHeight;
      }
      markers.push(
        makeWideLineStrip(
          CANDIDATE_TRAJECTORY_NS,
          5200 + rank,
          h,
          candidate.points,
          color,
          (0.22 + 0.28 * importance) * 0.5,
        ),
      );

      // Stagger labels along their own polylines, including two-point candidates.
      const labelIndex =
        ((candidate.points.length - 1) * (rank + 1)) / (MAX_CANDIDATE_TRAJECTORIES + 1);
      const segmentIndex = Math.floor(labelIndex);
      const start = candidate.points[segmentIndex]!;
      const end = candidate.points[segmentIndex + 1]!;
      const fraction = labelIndex - segmentIndex;
      markers.push(
        makeText(
          CANDIDATE_TRAJECTORY_NS,
          5300 + rank,
          h,
          start.x + (end.x - start.x) * fraction,
          start.y + (end.y - start.y) * fraction,
          trajectoryHeight + CANDIDATE_COST_LABEL_HEIGHT,
          `cost=${Number.isFinite(candidate.cost) ? candidate.cost.toFixed(2) : "N/A"}`,
          withAlpha(color, 1),
          CANDIDATE_COST_LABEL_FONT_SIZE,
          true,
          false,
          { worldFontSize: 0.26, screenFontSize: CANDIDATE_COST_LABEL_FONT_SIZE },
        ),
      );
    });

    // 4. parking_space → 仅在消息声明有效停车位时显示闭合轮廓。
    const parkingSpace = m.parking_space as Obj | undefined;
    const parkingSpaceId = parkingSpace?.id;
    const parkingSpacePoints = ((parkingSpace?.polygon as Obj[] | undefined) ?? []).map(
      (point) => ({
        x: (point.x as number) ?? 0,
        y: (point.y as number) ?? 0,
        z: (point.z as number) ?? 0,
      }),
    );
    if (
      typeof parkingSpaceId === "number" &&
      parkingSpaceId >= 0 &&
      parkingSpacePoints.length >= 3
    ) {
      markers.push(
        makeLineLoop(
          "parking_space",
          3,
          h,
          parkingSpacePoints,
          { r: 0.3, g: 1, b: 0.3, a: 0.5 },
          0.3,
        ),
      );
    }

    // 5. 规划元数据标签：收缩为一行，贴近轨迹起点，避免占据场景中心
    const scenarioType = m.scenario_type ?? 0;
    const stageType = m.stage_type ?? 0;
    const targetSpeed = (m.target_speed as number) ?? 0;
    const errorCode = (m.error_code as number) ?? 0;
    const laneId = (m.lane_id as number) ?? 0;
    const targetLaneId = (m.target_lane_id as number) ?? 0;

    if (trajPoints.length > 0) {
      const start = trajPoints[0]!;
      const labelText = `PLAN ${(targetSpeed * 3.6).toFixed(1)}km/h  ${getStageTypeName(stageType)}  ${getScenarioTypeName(scenarioType)}  lane:${laneId}->${targetLaneId}  err:${errorCode}`;
      markers.push(
        makeText(
          "planning_info",
          3,
          h,
          start.x + 1.4,
          start.y - 0.6,
          start.z + 0.5,
          labelText,
          { r: 0.92, g: 1, b: 0.82, a: 0.94 },
          0.28,
        ),
      );
    }

    // 6. main_decision → 参考 Dreamview Plus 的 ego-level decision 分组
    const mainDecisionHeading = getMainDecisionHeading(tpts, ppts);
    const mainStopVisual = getMainDecisionStopVisual(m);
    const mainChangeVisual = getMainDecisionChangeVisual(m);
    if (mainStopVisual) {
      pushMainDecisionStop(markers, h, mainDecisionHeading, mainStopVisual);
    }
    if (mainChangeVisual) {
      pushMainDecisionChange(markers, h, mainDecisionHeading, mainChangeVisual);
    }

    // 7. obstalce_decision → Dreamview 风格的 object decision fence/icon
    const obstacleDecisions = (m.obstalce_decision as Obj[] | undefined) ?? [];
    obstacleDecisions.forEach((obs, i) => {
      const decisionType = (obs.decision_type as number) ?? 0;
      // Only active stop, follow, and overtake decisions need a virtual decision fence.
      if (!VISIBLE_OBJECT_DECISION_TYPES.has(decisionType)) {
        return;
      }

      // fence_point 是 optional；缺失时不能把 object decision 误画到原点。
      const rawFencePoint = obs.fence_point;
      if (rawFencePoint == undefined || typeof rawFencePoint !== "object") {
        return;
      }
      const fencePoint = rawFencePoint as Obj;
      const x = fencePoint.x;
      const y = fencePoint.y;
      if (
        typeof x !== "number" ||
        !Number.isFinite(x) ||
        typeof y !== "number" ||
        !Number.isFinite(y)
      ) {
        return;
      }
      const rawZ = fencePoint.z;
      const z = typeof rawZ === "number" && Number.isFinite(rawZ) ? rawZ : 0;
      const rawHeading = obs.fence_heading;
      const heading =
        typeof rawHeading === "number" && Number.isFinite(rawHeading) ? rawHeading : 0;
      const rawObstacleId = obs.obstacle_id;
      // Non-finite ids (NaN/garbage) fall back to the loop index so the marker
      // id math below always yields a usable, unique-per-slot base.
      const obstacleId =
        typeof rawObstacleId === "number" && Number.isFinite(rawObstacleId) ? rawObstacleId : i;
      const matchedObstacle = findPerceptionObstacleForDecision(obstacleId, frameId, stamp);
      const decisionStyle = getPlanningDecisionStyle(decisionType);
      const decisionImages = getPlanningDecisionImages(decisionType);
      // Stable object identity lets a new planning frame update only this
      // decision's fence/icon instead of clearing the entire topic.
      const fenceMarkerBaseId = 100 + Math.abs(Math.trunc(obstacleId)) * 10;
      const fenceOrigin = { x, y, z: z + 0.05 };
      const fenceOutline = buildVerticalPanelOutline(fenceOrigin, heading, 11.625, 3);
      const iconCenter = rotateAround(fenceOrigin, heading, 0, 3, 3.6);
      const obstacleCenter = matchedObstacle
        ? {
            x: matchedObstacle.x,
            y: matchedObstacle.y,
            z: matchedObstacle.z + matchedObstacle.height * 0.55 + DECISION_LINK_Z_LIFT,
          }
        : undefined;
      const fenceLinkCenter = { x, y, z: z + 1.55 + DECISION_LINK_Z_LIFT };

      if (decisionImages) {
        markers.push(
          makeCube(
            OBJECT_DECISION_NS,
            fenceMarkerBaseId,
            h,
            x,
            y,
            z + 0.05,
            DECISION_FENCE_THICKNESS,
            DECISION_FENCE_WIDTH,
            DECISION_FENCE_HEIGHT,
            heading,
            withAlpha(decisionStyle.color, 0.18),
          ),
        );
        markers.push(
          makeBoxEdges(
            OBJECT_DECISION_NS,
            fenceMarkerBaseId + 1,
            h,
            x,
            y,
            z + 0.05,
            DECISION_FENCE_THICKNESS,
            DECISION_FENCE_WIDTH,
            DECISION_FENCE_HEIGHT,
            heading,
            withAlpha(decisionStyle.color, 1),
            0.05,
          ),
        );
        markers.push(
          makeMeshResource(
            OBJECT_DECISION_NS,
            fenceMarkerBaseId + 2,
            h,
            x,
            y,
            z + 1.55,
            heading,
            { x: 1, y: DECISION_FENCE_WIDTH, z: DECISION_FENCE_HEIGHT },
            decisionImages.fence,
          ),
        );
      } else {
        markers.push(
          makeTriangleList(
            OBJECT_DECISION_NS,
            fenceMarkerBaseId,
            h,
            buildVerticalPanelTriangles(fenceOrigin, heading, 11.625, 3),
            withAlpha(decisionStyle.color, 0.34),
          ),
        );
        markers.push(
          makeLineLoop(
            OBJECT_DECISION_NS,
            fenceMarkerBaseId + 1,
            h,
            fenceOutline,
            withAlpha(decisionStyle.color, 1),
            0.08,
          ),
        );
      }
      if (
        decisionType === 4 &&
        obstacleCenter &&
        (Math.abs(obstacleCenter.x - x) > 0.6 || Math.abs(obstacleCenter.y - y) > 0.6)
      ) {
        markers.push(
          makeLineList(
            OBJECT_DECISION_NS,
            fenceMarkerBaseId + 3,
            h,
            buildDashedSegments(obstacleCenter, fenceLinkCenter),
            withAlpha(decisionStyle.color, 1),
            0.05,
          ),
        );
      }
      if (decisionImages) {
        markers.push(
          makeMeshResource(
            OBJECT_DECISION_NS,
            fenceMarkerBaseId + 4,
            h,
            iconCenter.x,
            iconCenter.y,
            iconCenter.z,
            heading,
            {
              x: PLANNING_DECISION_ICON_PIXEL_SIZE,
              y: PLANNING_DECISION_ICON_PIXEL_SIZE,
              z: PLANNING_DECISION_ICON_PIXEL_SIZE,
            },
            `${decisionImages.icon}#billboard`,
          ),
        );
      } else {
        const fallbackBadgeResource = getFallbackDecisionBadgeResource(decisionStyle);
        markers.push(
          makeMeshResource(
            OBJECT_DECISION_NS,
            fenceMarkerBaseId + 4,
            h,
            iconCenter.x,
            iconCenter.y,
            iconCenter.z,
            heading,
            {
              x: PLANNING_DECISION_ICON_PIXEL_SIZE,
              y: PLANNING_DECISION_ICON_PIXEL_SIZE,
              z: PLANNING_DECISION_ICON_PIXEL_SIZE,
            },
            fallbackBadgeResource,
          ),
        );
      }
    });

    const objectDecisionLifetime = timePolicy.planningObjectDecision.durationNs;
    for (const marker of markers) {
      if (marker.ns === OBJECT_DECISION_NS) {
        marker.lifetime = {
          sec: Number(objectDecisionLifetime / 1_000_000_000n),
          nsec: Number(objectDecisionLifetime % 1_000_000_000n),
        };
      }
    }

    const currentIdentities = new Map<string, { ns: string; id: number }>();
    for (const marker of markers) {
      if (typeof marker.ns === "string" && typeof marker.id === "number") {
        currentIdentities.set(`${marker.ns}:${marker.id}`, { ns: marker.ns, id: marker.id });
      }
    }
    // Decision fences/icons carry a 300ms Marker lifetime so a planning frame
    // WITHOUT decisions keeps them on screen (spec: 决策短暂缺失期间保留) —
    // eager DELETE on those frames would defeat the lifetime and make fences
    // flicker away instantly. Only frames that actively publish decisions
    // delete identities (the object set shrank); other namespaces keep the
    // immediate-precision behavior.
    const hasObjectDecisions = markers.some((marker) => marker.ns === OBJECT_DECISION_NS);
    const previousIdentities = planningMarkerIdentitiesByTopic.get(event.topic);
    for (const [key, identity] of previousIdentities ?? []) {
      if (currentIdentities.has(key)) {
        continue;
      }
      if (identity.ns === OBJECT_DECISION_NS && !hasObjectDecisions) {
        continue;
      }
      markers.push(makeDelete(frameId, stamp, identity.ns, identity.id));
    }
    const nextIdentities = new Map(currentIdentities);
    if (!hasObjectDecisions) {
      // Preserve the last decision frame's identities so the shrink-diff above
      // still runs when decisions return after a decision-less gap.
      for (const [key, identity] of previousIdentities ?? []) {
        if (identity.ns === OBJECT_DECISION_NS && !nextIdentities.has(key)) {
          nextIdentities.set(key, identity);
        }
      }
    }
    planningMarkerIdentitiesByTopic.set(event.topic, nextIdentities);

    return { markers };
  },
};

// ── perception_nn_msgs.msg.Trajectory → MarkerArray ───────────────────────
// points[]: PointXY { x, y }  → ns="trajectory"

export const nnTrajectoryConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "perception_nn_msgs.msg.Trajectory",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const pts = (m.points as Obj[] | undefined) ?? [];

    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];

    const points = pts.map((p) => ({ x: (p.x as number) ?? 0, y: (p.y as number) ?? 0, z: 0 }));
    if (points.length > 1) {
      markers.push(makeWideLineStrip("trajectory", 0, h, points, { r: 0, g: 1, b: 1, a: 1 }, 0.15));
    }

    return { markers };
  },
};

// ── perception_nn_msgs.msg.LaneLines → MarkerArray ────────────────────────
// lanelines[].line3d[]: SplitLine3F { points[]: PointXYZ }  → ns="lane" / "label"

export const nnLaneLinesConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "perception_nn_msgs.msg.LaneLines",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const lanelines = (m.lanelines as Obj[] | undefined) ?? [];
    const isVld = isVldTopic(event.topic);
    const isAvm = isAvmEdgeTopic(event.topic);
    const usesSpecialLaneStyle = isVld || isAvm;
    const tagPrefix = isVld ? "[VLD] " : isAvm ? "[AVM] " : "";

    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
    let laneIdx = 0;
    let pointsLineIdx = 0;
    let curveLineIdx = 0;
    let labelIdx = 0;

    for (const lane of lanelines) {
      const laneId = (lane.id as number) ?? laneIdx;
      const position = extractEnumValue(lane.position, "position");
      const style = lanePriorityStyle(position);
      const splits = (lane.line3d as Obj[] | undefined) ?? [];
      let labelPoint: Vec3 | undefined;
      let primaryType = 0;
      let primaryColor = 0;
      let longestLength = -1;

      for (const split of splits) {
        const pts = (split.points as Obj[] | undefined) ?? [];
        const lineType = extractEnumValue(split.type, "laneline_type");
        const lineColor = extractEnumValue(split.color, "color");
        const rawPoints = pts.map((p) => ({
          x: (p.x as number) ?? 0,
          y: (p.y as number) ?? 0,
          z: (p.z as number) ?? 0,
        }));
        // AVM 近场线只使用模型输出的原始 points，不绘制 line_curve。
        const curvePoints = isAvm ? [] : sampleNnLineCurve(split.line_curve as Obj | undefined);
        const lineVariants = isVld
          ? [
              { namespace: "pointsLine", id: pointsLineIdx++, points: rawPoints },
              { namespace: "curveline", id: curveLineIdx++, points: curvePoints },
            ]
          : isAvm
            ? [{ namespace: "pointsLine", id: pointsLineIdx++, points: rawPoints }]
            : [
                {
                  namespace: "lane",
                  id: laneIdx++,
                  points: rawPoints.length > 1 ? rawPoints : curvePoints,
                },
              ];

        for (const { namespace, id, points } of lineVariants) {
          if (points.length <= 1) {
            continue;
          }

          const baseColor =
            (isAvm || isVld) && lineType === 9
              ? VLD_CURB_COLOR
              : isAvm
                ? AVM_LINE_COLOR
                : nnLaneRenderColor(lineColor);
          const width = usesSpecialLaneStyle
            ? nnSpecialLaneLineWidth(lineType, style.width)
            : style.width;
          const lineMarker =
            usesSpecialLaneStyle && NN_LANE_DASHED_TYPES.has(lineType)
              ? makeDashedLineStrip(
                  namespace,
                  id,
                  h,
                  points,
                  withAlpha(baseColor, style.alpha),
                  width,
                  NN_LANE_DASH_STYLE,
                )
              : makeLineStrip(namespace, id, h, points, withAlpha(baseColor, style.alpha), width);
          markers.push(lineMarker);

          if (points.length > longestLength) {
            longestLength = points.length;
            labelPoint = points[Math.floor(points.length / 2)];
            primaryType = lineType;
            primaryColor = lineColor;
          }
        }
      }

      if (style.label && labelPoint) {
        const labelText = `${tagPrefix}#${laneId} ${getLanePositionName(position)} ${getLaneLineTypeName(primaryType)} ${getNnLaneLineColorName(primaryColor)}`;
        markers.push(
          makeText(
            "label",
            labelIdx++,
            h,
            labelPoint.x,
            labelPoint.y,
            labelPoint.z + 0.4,
            labelText,
            { r: 1, g: 1, b: 1, a: 0.92 },
            PERCEPTION_LANE_LABEL_FONT_SIZE,
            true,
          ),
        );
      }
    }

    return { markers };
  },
};

// ── perception_em_msgs.msg.EmLanes → MarkerArray ──────────────────────────
// ns="lane_mark" / "emergency_lane" / "lane_center" / "left_boundary" / "right_boundary" / "label"

export const emLanesConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "perception_em_msgs.msg.EmLanes",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const laneMarks = (m.lane_mark as Obj[] | undefined) ?? [];

    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
    let markIdx = 0;
    let centerIdx = 0;
    let labelIdx = 0;
    let stopLineIdx = 0;

    // RViz bridge promotes the two marking IDs of a lane_type=3 lane to an
    // emergency_lane namespace. Keep the decision at the message level so a
    // lane mark can be rendered correctly even when it appears before lane_info.
    const emergencyLaneLineIds = new Set<number>();
    const laneInfos = (m.lane_info as Obj[] | undefined) ?? [];
    for (const info of laneInfos) {
      if (Number(info.lane_type ?? 0) === 3) {
        const leftLineId = Number(info.leftline_id ?? 0);
        const rightLineId = Number(info.rightline_id ?? 0);
        if (Number.isFinite(leftLineId)) {
          emergencyLaneLineIds.add(leftLineId);
        }
        if (Number.isFinite(rightLineId)) {
          emergencyLaneLineIds.add(rightLineId);
        }
      }
    }

    const pushLaneIdLabels = (
      points: Vec3[],
      laneId: number,
      laneOrder: number,
      sStep: number,
    ): void => {
      let distance = 0;
      let lastLabelDistance = 0;
      for (let i = 0; i < points.length; i++) {
        if (i > 0) {
          distance += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
        }
        if (i === 0 || i === points.length - 1 || distance - lastLabelDistance > 100) {
          const pt = points[i]!;
          markers.push(
            makeText(
              "label",
              labelIdx++,
              h,
              pt.x,
              pt.y,
              pt.z + 0.5,
              `${laneId}(${laneOrder})`,
              { r: 0, g: 1, b: 1, a: 0.8 },
              PERCEPTION_LANE_LABEL_FONT_SIZE,
              true,
            ),
          );
          lastLabelDistance = i === 0 ? distance + sStep : distance;
        }
      }
    };

    // lane_mark - 白色半透明
    for (const mark of laneMarks) {
      const laneType = extractEnumValue(mark.type, "type");
      const laneMarkId = Number(mark.id ?? 0);
      const isEmergencyLane = emergencyLaneLineIds.has(laneMarkId);
      const points = toLanePoints(
        mark.pts_vehicle_coord as Obj[] | undefined,
        mark.curve_vehicle_coord as Obj | undefined,
      );
      if (points.length > 1) {
        const namespace = isEmergencyLane ? "emergency_lane" : "lane_mark";
        const color = withAlpha(EM_LANE_MARK_COLOR, isEmergencyLane ? 0.75 : 0.5);
        markers.push(
          !isEmergencyLane && laneType === 1
            ? makeDashedLineStrip(namespace, markIdx++, h, points, color, 0.15, EM_LANE_DASH_STYLE)
            : makeLineStrip(namespace, markIdx++, h, points, color, 0.15),
        );
      }
    }

    // lane_info 中心线 - RViz 风格红色低透明实线
    for (const [laneIndex, info] of laneInfos.entries()) {
      const laneId = (info.lane_id as number) ?? 0;
      // RViz's em_lanes visualization shows lane_id(lane_order), not lane_type.
      const laneOrder = (info.lane_order as number) ?? 0;
      const centerPoints = toLanePoints(
        info.pts_center as Obj[] | undefined,
        info.curve_center as Obj | undefined,
      );
      if (centerPoints.length > 1) {
        // RViz renders the center line as a low-alpha solid line.
        markers.push(
          makeLineStrip(
            "lane_center",
            centerIdx++,
            h,
            centerPoints,
            withAlpha(EM_LANE_CENTER_COLOR, 0.2),
            0.15,
          ),
        );
        pushLaneIdLabels(centerPoints, laneId, laneOrder, laneIndex * 5);
      }

      stopLineIdx = pushStopLineMarkers(markers, h, stopLineIdx, info);
    }

    // left_road_boudary - 红色
    const leftBoundary = (m.left_road_boudary as Obj[] | undefined) ?? [];
    const leftPts = leftBoundary.map((p) => ({
      x: (p.x as number) ?? 0,
      y: (p.y as number) ?? 0,
      z: 0,
    }));
    if (leftPts.length > 1) {
      markers.push(
        makeLineStrip("left_boundary", 0, h, leftPts, EM_LANE_LEFT_BOUNDARY_COLOR, 0.15),
      );
    }

    // right_road_boudary - 蓝色
    const rightBoundary = (m.right_road_boudary as Obj[] | undefined) ?? [];
    const rightPts = rightBoundary.map((p) => ({
      x: (p.x as number) ?? 0,
      y: (p.y as number) ?? 0,
      z: 0,
    }));
    if (rightPts.length > 1) {
      markers.push(
        makeLineStrip("right_boundary", 0, h, rightPts, EM_LANE_RIGHT_BOUNDARY_COLOR, 0.15),
      );
    }

    return { markers };
  },
};

// ── viewlane_msgs.msg.ViewLaneInfo → MarkerArray ──────────────────────────
// lanes[].lane_geom[]: Point2D, centers[].lane_geom[]: Point2D → ns="lane" / "center"

export const viewLaneConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "viewlane_msgs.msg.ViewLaneInfo",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const lanes = (m.lanes as Obj[] | undefined) ?? [];
    const centers = (m.centers as Obj[] | undefined) ?? [];

    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
    let laneIdx = 0;
    let centerIdx = 0;

    for (const lane of lanes) {
      const pts = (lane.lane_geom as Obj[] | undefined) ?? [];
      const points = pts.map((p) => ({ x: (p.x as number) ?? 0, y: (p.y as number) ?? 0, z: 0 }));
      if (points.length > 1) {
        markers.push(
          makeLineStrip("lane", laneIdx++, h, points, { r: 0.3, g: 0.8, b: 1, a: 1 }, 0.12),
        );
      }
    }

    for (const center of centers) {
      const pts = (center.lane_geom as Obj[] | undefined) ?? [];
      const points = pts.map((p) => ({ x: (p.x as number) ?? 0, y: (p.y as number) ?? 0, z: 0 }));
      if (points.length > 1) {
        markers.push(
          makeLineStrip("center", centerIdx++, h, points, { r: 1, g: 1, b: 1, a: 1 }, 0.1),
        );
      }
    }

    return { markers };
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// 定位类 — 输出 LocationFix / PoseInFrame，非 3D marker，保持不变
// ═══════════════════════════════════════════════════════════════════════════

// 数据坐标系为 GCJ-02，百度地图需要 BD-09
const PI = Math.PI;
const X_PI = (PI * 3000.0) / 180.0;

function gcj02ToBd09(lng: number, lat: number): { lng: number; lat: number } {
  const z = Math.sqrt(lng * lng + lat * lat) + 0.00002 * Math.sin(lat * X_PI);
  const theta = Math.atan2(lat, lng) + 0.000003 * Math.cos(lng * X_PI);
  return {
    lng: z * Math.cos(theta) + 0.0065,
    lat: z * Math.sin(theta) + 0.006,
  };
}

// ── localization_msgs.msg.LocalizeOutput → foxglove.LocationFix ───────────
export const localizeOutputLocationConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "localization_msgs.msg.LocalizeOutput",
  toSchemaName: "foxglove.LocationFix",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const globalResult = (m.global_localize_result as Obj | undefined) ?? {};
    const globalLevel = (globalResult.global_level as Obj | undefined) ?? {};
    const gcjLng = (globalLevel.longitude as number) ?? 0;
    const gcjLat = (globalLevel.latitude as number) ?? 0;
    const bd09 = gcj02ToBd09(gcjLng, gcjLat);
    return {
      timestamp: getEffectiveEventTime(event),
      frame_id: "map",
      latitude: bd09.lat,
      longitude: bd09.lng,
      altitude: (globalLevel.altitude as number) ?? 0,
      position_covariance: [0, 0, 0, 0, 0, 0, 0, 0, 0],
      position_covariance_type: 0,
    };
  },
};

// ── localization_msgs.msg.GlobalLocalizeResult → foxglove.LocationFix ─────
export const globalLocalizeResultLocationConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "localization_msgs.msg.GlobalLocalizeResult",
  toSchemaName: "foxglove.LocationFix",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const globalLevel = (m.global_level as Obj | undefined) ?? {};
    const gcjLng = (globalLevel.longitude as number) ?? 0;
    const gcjLat = (globalLevel.latitude as number) ?? 0;
    const bd09 = gcj02ToBd09(gcjLng, gcjLat);
    return {
      timestamp: getEffectiveEventTime(event),
      frame_id: "map",
      latitude: bd09.lat,
      longitude: bd09.lng,
      altitude: (globalLevel.altitude as number) ?? 0,
      position_covariance: [0, 0, 0, 0, 0, 0, 0, 0, 0],
      position_covariance_type: 0,
    };
  },
};

// ── canbus_sensor_msgs.msg.SensorGps → foxglove.LocationFix ───────────────
export const sensorGpsLocationConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "canbus_sensor_msgs.msg.SensorGps",
  toSchemaName: "foxglove.LocationFix",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const gcjLng = (m.longitude as number) ?? 0;
    const gcjLat = (m.lattitude as number) ?? 0; // 原 proto 拼写为 lattitude
    const bd09 = gcj02ToBd09(gcjLng, gcjLat);
    return {
      timestamp: getEffectiveEventTime(event),
      frame_id: "map",
      latitude: bd09.lat,
      longitude: bd09.lng,
      altitude: (m.height as number) ?? 0,
      position_covariance: [0, 0, 0, 0, 0, 0, 0, 0, 0],
      position_covariance_type: 0,
    };
  },
};

// ── localization_msgs.msg.LocalLocalizeResult → foxglove.PoseInFrame ──────
export const localizationPoseConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "localization_msgs.msg.LocalLocalizeResult",
  toSchemaName: "foxglove.PoseInFrame",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const pos = (m.position as Obj | undefined) ?? {};
    const rot = (m.rotation as Obj | undefined) ?? {};
    return {
      timestamp: getEffectiveEventTime(event),
      frame_id: "local",
      pose: {
        position: {
          x: (pos.x as number) ?? 0,
          y: (pos.y as number) ?? 0,
          z: (pos.z as number) ?? 0,
        },
        orientation: {
          x: (rot.qx as number) ?? 0,
          y: (rot.qy as number) ?? 0,
          z: (rot.qz as number) ?? 0,
          w: (rot.qw as number) ?? 1,
        },
      },
    };
  },
};
