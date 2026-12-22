// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// PNC → visualization_msgs.msg.MarkerArray（按 ns 细分显隐）
//
// safety_msgs.msg.SafetyOutput  → ns="safety" (TEXT) / "aes_virtual_target" (LINE_STRIP)
// control_msgs.msg.Control      → ns="control" (TEXT)
// control_msgs.msg.ControlDebug → ns="matched_position_point_marker" / "matched_point_marker"
//                                 / "planning_trajectory" / "resample_trajectory" / "predicted_trajectory"
// planning_msgs.msg.ReferenceLines → ns="current_lane" / "other_lane"
// routing_msgs.msg.RoutingInfo  → ns="routing" (TEXT)

import type { RegisterMessageConverterArgs } from "@lichtblick/suite";
import { getEffectiveEventTime } from "@lichtblick/suite-base/util/messageTime";

import {
  AES_VIRTUAL_TARGET_COLOR,
  REF_LINE_CURRENT_COLOR,
  REF_LINE_OTHER_COLOR,
  REF_LINE_TURN_COLOR,
} from "./colors";
import { normalizeVehicleFrameId } from "./coordinateFrames";
import {
  type Color,
  type Obj,
  type Vec3,
  makeArrow,
  makeDeleteAll,
  makeHeader,
  makeLineLoop,
  makeLineStrip,
  makePoints,
  makeSphere,
  makeText,
} from "./markerHelpers";

// ── 风险类型枚举 ──────────────────────────────────────────────────────────
const RISK_TYPE_NAMES: Record<number, string> = {
  0: "NONE",
  1: "COLLISION",
  2: "OCCLUSION",
  3: "OUT_OF_LANE",
};

function getRiskTypeName(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  const t = Number(value ?? 0);
  return RISK_TYPE_NAMES[t] ?? `TYPE_${t}`;
}

// ── 风险等级枚举 ──────────────────────────────────────────────────────────
const RISK_LEVEL_NAMES: Record<number, string> = {
  0: "SAFE",
  1: "LOW",
  2: "MEDIUM",
  3: "HIGH",
};

function getRiskLevelName(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  const l = Number(value ?? 0);
  return RISK_LEVEL_NAMES[l] ?? `LEVEL_${l}`;
}

// ── 档位枚举 ──────────────────────────────────────────────────────────────
const GEAR_NAMES: Record<number, string> = {
  0: "P",
  1: "R",
  2: "N",
  3: "D",
  4: "D",
};

function getGearName(g: number): string {
  return GEAR_NAMES[g] ?? `G_${g}`;
}

// ── 转向灯枚举 ────────────────────────────────────────────────────────────
const TURN_SIGNAL_NAMES: Record<number, string> = {
  0: "OFF",
  1: "LEFT",
  2: "RIGHT",
};

function getTurnSignalName(ts: number): string {
  return TURN_SIGNAL_NAMES[ts] ?? `TS_${ts}`;
}

type TurnPoint = Obj & { x: number; y: number };

function hasFiniteTurnPoint(turnPoint: Obj | undefined): turnPoint is TurnPoint {
  if (!turnPoint) {
    return false;
  }
  return (
    typeof turnPoint.x === "number" &&
    Number.isFinite(turnPoint.x) &&
    typeof turnPoint.y === "number" &&
    Number.isFinite(turnPoint.y)
  );
}

// ── Vehicle ID 提取 ───────────────────────────────────────────────────────
function extractVehicleId(vehicleId: Obj | undefined): string {
  if (!vehicleId) {
    return "?";
  }
  const bytes = vehicleId._bytes as number[] | undefined;
  if (bytes && bytes.length > 0) {
    return String.fromCharCode(...bytes);
  }
  const data = vehicleId.data as number[] | undefined;
  if (data && data.length > 0) {
    return String.fromCharCode(...data);
  }
  return "?";
}

function asObjArray(value: unknown): Obj[] {
  return Array.isArray(value) ? (value as Obj[]) : [];
}

function getChartLineSeries(
  charts: Obj[] | undefined,
  chartIndex: number,
  lineIndex: number,
): { x: number[]; y: number[] } {
  const line = asObjArray(asObjArray(charts)[chartIndex]?.lines)[lineIndex];
  const points = asObjArray(line?.point);
  return {
    x: points.map((point) => (point.x as number) ?? 0),
    y: points.map((point) => (point.y as number) ?? 0),
  };
}

function getTrajectorySeries(points: Obj[] | undefined): {
  relativeTime: number[];
  speed: number[];
  acceleration: number[];
  jerk: number[];
  station: number[];
  theta: number[];
  kappa: number[];
  dKappa: number[];
} {
  const trajectoryPoints = asObjArray(points);
  return {
    relativeTime: trajectoryPoints.map((point) => (point.relative_time as number) ?? 0),
    speed: trajectoryPoints.map((point) => (point.v as number) ?? 0),
    acceleration: trajectoryPoints.map((point) => (point.a as number) ?? 0),
    jerk: trajectoryPoints.map((point) => (point.da as number) ?? 0),
    station: trajectoryPoints.map(
      (point) => ((point.path_point as Obj | undefined)?.s as number) ?? 0,
    ),
    theta: trajectoryPoints.map(
      (point) => ((point.path_point as Obj | undefined)?.theta as number) ?? 0,
    ),
    kappa: trajectoryPoints.map(
      (point) => ((point.path_point as Obj | undefined)?.kappa as number) ?? 0,
    ),
    dKappa: trajectoryPoints.map(
      (point) => ((point.path_point as Obj | undefined)?.dkappa as number) ?? 0,
    ),
  };
}

// V2V 紫色 / 自车橙红色
const COLOR_V2V: Color = { r: 0.8, g: 0.4, b: 1.0, a: 1.0 };
const COLOR_EGO: Color = { r: 0.96, g: 0.22, b: 0.06, a: 1.0 };
const AES_VIRTUAL_TARGET_NAMESPACE = "aes_virtual_target";
const AES_VIRTUAL_TARGET_Z = 0.1;
const SAFETY_CONTROL_TOPIC = "/pnc/safety_control";
const SLAVE_SAFETY_CONTROL_TOPIC = "/slave/pnc/safety_control";
const V2V_SAFETY_CONTROL_TOPIC = "/v2v/pnc/safety_control";
const AES_VIRTUAL_TARGET_TOPICS = new Set([
  SAFETY_CONTROL_TOPIC,
  SLAVE_SAFETY_CONTROL_TOPIC,
  V2V_SAFETY_CONTROL_TOPIC,
]);

function getFiniteNumber(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : undefined;
  return number != undefined && Number.isFinite(number) ? number : undefined;
}

function makeAesVirtualTargetMarker(debug: Obj | undefined, header: Obj): Obj | undefined {
  const x = getFiniteNumber(debug?.reserved_1);
  const y = getFiniteNumber(debug?.reserved_2);
  const length = getFiniteNumber(debug?.reserved_3);
  const width = getFiniteNumber(debug?.reserved_4);
  const heading = getFiniteNumber(debug?.reserved_5);
  if (
    x == undefined ||
    y == undefined ||
    length == undefined ||
    width == undefined ||
    heading == undefined ||
    length <= 0 ||
    width <= 0
  ) {
    return undefined;
  }

  const halfLength = length / 2;
  const halfWidth = width / 2;
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  const points: Vec3[] = [
    { x: halfLength, y: halfWidth },
    { x: halfLength, y: -halfWidth },
    { x: -halfLength, y: -halfWidth },
    { x: -halfLength, y: halfWidth },
  ].map((point) => ({
    x: x + point.x * cos - point.y * sin,
    y: y + point.x * sin + point.y * cos,
    z: AES_VIRTUAL_TARGET_Z,
  }));

  return makeLineLoop(
    AES_VIRTUAL_TARGET_NAMESPACE,
    0,
    header,
    points,
    AES_VIRTUAL_TARGET_COLOR,
    0.1,
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// safety_msgs.msg.SafetyOutput → MarkerArray (ns="safety", TEXT; ns="aes_virtual_target", LINE_STRIP)
// ═══════════════════════════════════════════════════════════════════════════

export const pncSafetyConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "safety_msgs.msg.SafetyOutput",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    if (!AES_VIRTUAL_TARGET_TOPICS.has(event.topic)) {
      return undefined;
    }

    const m = msg as Obj;
    const commonHeader = m.common_header as Obj | undefined;
    const isV2v = event.topic === V2V_SAFETY_CONTROL_TOPIC;
    const vehicleId = isV2v ? extractVehicleId(commonHeader?.vehicle_id as Obj | undefined) : "";
    const prefix = isV2v ? `V2V[${vehicleId}]` : "PNC";

    const riskType = m.risk_type ?? 0;
    const riskLevel = m.risk_level ?? 0;
    const emergencyBrake = (m.emergency_brake_required as boolean) ?? false;
    const decelerate = (m.decelerate as number) ?? 0;
    const steering = (m.steering as number) ?? 0;
    const gearPos = (m.gear_position as number) ?? 0;
    const turnSignal = (m.turn_signal as number) ?? 0;
    const rawErrorCode = m.error_code;
    const errorCode =
      typeof rawErrorCode === "string" || typeof rawErrorCode === "number" ? rawErrorCode : 0;
    const seqNum = (commonHeader?.sequence_num as number) ?? 0;

    const color = isV2v ? COLOR_V2V : COLOR_EGO;

    let text: string;
    if (isV2v) {
      text = `${prefix} Safety | risk:${getRiskTypeName(riskType)}/${getRiskLevelName(riskLevel)} | error_code:${errorCode}`;
    } else {
      const scDebug = m.safety_control_debug as Obj | undefined;
      const obsId = (scDebug?.target_obstacle_id as number) ?? 0;
      const dist = (scDebug?.current_distance as number) ?? 0;
      const dMin = (scDebug?.d_min as number) ?? 0;
      const ttc = (scDebug?.ttc as number) ?? 0;
      text = [
        `${prefix} SafetyControl | risk:${getRiskTypeName(riskType)}/${getRiskLevelName(riskLevel)} | brake:${emergencyBrake} steer:${steering}`,
        `decel:${decelerate} gear:${getGearName(gearPos)} turn:${getTurnSignalName(turnSignal)}`,
        `debug: obs_id:${obsId} dist:${dist.toFixed(1)} d_min:${dMin.toFixed(1)} ttc:${ttc.toFixed(2)}`,
        `error_code:${errorCode} seq:${seqNum}`,
      ].join("\n");
    }

    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);

    const markers = [
      makeDeleteAll(frameId, stamp),
      makeText("safety", 0, h, 0, 0, 0, text, color, 0.4),
    ];
    const virtualTarget = makeAesVirtualTargetMarker(m.safety_control_debug as Obj | undefined, h);
    if (virtualTarget != undefined) {
      markers.push(virtualTarget);
    }

    return { markers };
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// control_msgs.msg.Control → MarkerArray (ns="control", TEXT)
// ═══════════════════════════════════════════════════════════════════════════

export const pncControlConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "control_msgs.msg.Control",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const commonHeader = m.common_header as Obj | undefined;
    const isV2v = event.topic.startsWith("/v2v/");
    const vehicleId = isV2v ? extractVehicleId(commonHeader?.vehicle_id as Obj | undefined) : "";
    const prefix = isV2v ? `V2V[${vehicleId}]` : "PNC";

    const acceleration = (m.acceleration as number) ?? 0;
    const speed = (m.speed as number) ?? 0;
    const steering = (m.steering as number) ?? 0;
    const steeringRate = (m.steering_rate as number) ?? 0;
    const wheelTorque = (m.wheel_torque as number) ?? 0;
    const decelerate = (m.decelerate as number) ?? 0;
    const gearPos = (m.gear_position as number) ?? 0;
    const turnSignal = (m.turn_signal as number) ?? 0;
    const vehicleMass = (m.vehicle_mass as number) ?? 0;
    const errorCode = (m.error_code as number) ?? 0;
    const seqNum = (commonHeader?.sequence_num as number) ?? 0;

    const color = isV2v ? COLOR_V2V : COLOR_EGO;

    let text: string;
    if (isV2v) {
      text = `${prefix} Control | steer:${steering.toFixed(1)}° accel:${acceleration.toFixed(2)} speed:${speed.toFixed(2)}m/s(${(speed * 3.6).toFixed(1)}km/h) | gear:${getGearName(gearPos)} error_code:${errorCode}`;
    } else {
      text = [
        `${prefix} Control | accel:${acceleration.toFixed(2)}m/s² speed:${speed.toFixed(2)}m/s(${(speed * 3.6).toFixed(1)}km/h)`,
        `steer:${steering.toFixed(1)}° rate:${steeringRate.toFixed(0)}°/s | torque:${wheelTorque}Nm decel:${decelerate}`,
        `gear:${getGearName(gearPos)} turn:${getTurnSignalName(turnSignal)} mass:${vehicleMass.toFixed(0)}kg | error_code:${errorCode} seq:${seqNum}`,
      ].join("\n");
    }

    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);

    return {
      markers: [
        makeDeleteAll(frameId, stamp),
        makeText("control", 0, h, 0, 0, 0, text, color, 0.4),
      ],
    };
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// control_msgs.msg.ControlDebug → MarkerArray
// 对齐 rviz_data_bridge planning_debug_tool.cpp 的 /pnc/control/predicted_trajectory_topic 输出：
// matched_position_point_marker(POINTS) / matched_point_marker(POINTS)
// planning_trajectory / resample_trajectory / predicted_trajectory(LINE_STRIP)
// ═══════════════════════════════════════════════════════════════════════════

type DebugPoint = Obj & { x: number; y: number };

function isDebugPoint(point: Obj | null | undefined): point is DebugPoint {
  return (
    !!point &&
    typeof point.x === "number" &&
    Number.isFinite(point.x) &&
    typeof point.y === "number" &&
    Number.isFinite(point.y) &&
    Math.abs(point.x) > 1e-6 &&
    Math.abs(point.y) > 1e-6
  );
}

function debugPoint(point: Obj | null | undefined): Vec3 {
  return {
    x: (point?.x as number) ?? 0,
    y: (point?.y as number) ?? 0,
    z: 0,
  };
}

function trajectoryPoints(value: unknown): Vec3[] {
  return asObjArray(value).flatMap((point) => {
    const x = point.x as number;
    const y = point.y as number;
    return typeof x === "number" &&
      Number.isFinite(x) &&
      typeof y === "number" &&
      Number.isFinite(y)
      ? [{ x, y, z: 0 }]
      : [];
  });
}

export const pncControlDebugConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "control_msgs.msg.ControlDebug",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);

    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
    const positionMatch = m.position_match_point as Obj | null | undefined;
    const timeMatch = m.time_match_point as Obj | null | undefined;

    // RViz 实际输出中 matched_point_marker 使用 position_match_point 坐标。
    // 这里保持与 rviz_data_bridge 一致的显示，避免两套工具出现点位错位。
    if (isDebugPoint(positionMatch)) {
      markers.push(
        makePoints(
          "matched_position_point_marker",
          markers.length,
          h,
          [debugPoint(positionMatch)],
          { r: 0, g: 1, b: 0, a: 1 },
          0.2,
        ),
      );
    }

    if (isDebugPoint(timeMatch)) {
      markers.push(
        makePoints(
          "matched_point_marker",
          markers.length,
          h,
          [debugPoint(positionMatch)],
          { r: 0, g: 1, b: 1, a: 1 },
          0.2,
        ),
      );
    }

    const planningTraj = trajectoryPoints(m.planning_trajectory);
    if (planningTraj.length > 1) {
      markers.push(
        makeLineStrip(
          "planning_trajectory",
          markers.length,
          h,
          planningTraj,
          { r: 0, g: 1, b: 0, a: 1 },
          0.1,
        ),
      );
    }

    const resampleTraj = trajectoryPoints(m.resample_trajectory);
    if (resampleTraj.length > 1) {
      markers.push(
        makeLineStrip(
          "resample_trajectory",
          markers.length,
          h,
          resampleTraj,
          { r: 1, g: 0, b: 0, a: 1 },
          0.1,
        ),
      );
    }

    const predictedTraj = trajectoryPoints(m.predicted_trajectory);
    if (predictedTraj.length > 1) {
      markers.push(
        makeLineStrip(
          "predicted_trajectory",
          markers.length,
          h,
          predictedTraj,
          { r: 0, g: 0, b: 1, a: 1 },
          0.1,
        ),
      );
    }

    return { markers };
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// planning_msgs.msg.ReferenceLines → MarkerArray
// ns="current_lane"(i=0, Dreamview 风格暖红主线) / "other_lane"(同色系候选线)
// ═══════════════════════════════════════════════════════════════════════════

const REF_LINE_TURN_NS = "refline_turn";

export const pncRefLinesConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "planning_msgs.msg.ReferenceLines",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);

    const refLines = (m.reference_lines as Obj[] | undefined) ?? [];
    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
    let otherIdx = 0;

    for (let i = 0; i < refLines.length; i++) {
      const line = refLines[i]!;
      const points = ((line.reference_points as Obj[] | undefined) ?? []).map((p) => ({
        x: (p.x as number) ?? 0,
        y: (p.y as number) ?? 0,
        z: 0,
      }));

      if (points.length > 1) {
        if (i === 0) {
          markers.push(makeLineStrip("current_lane", 0, h, points, REF_LINE_CURRENT_COLOR, 0.25));
        } else {
          markers.push(
            makeLineStrip("other_lane", otherIdx++, h, points, REF_LINE_OTHER_COLOR, 0.18),
          );
        }
      }

      const turnSignal = (line.turn_signal as number | undefined) ?? 0;
      const turnPoint = line.turn_point as Obj | undefined;
      const turnTheta = (line.turn_theta as number | undefined) ?? 0;
      if (!hasFiniteTurnPoint(turnPoint) || turnSignal === 0) {
        continue;
      }

      const arrowHeading = turnSignal === 1 ? turnTheta + Math.PI / 2 : turnTheta - Math.PI / 2;
      const arrowLength = 5;
      const sphereCenter = { x: turnPoint.x, y: turnPoint.y, z: 0 };
      const arrowEnd = {
        x: sphereCenter.x + Math.cos(arrowHeading) * arrowLength,
        y: sphereCenter.y + Math.sin(arrowHeading) * arrowLength,
        z: 0,
      };
      const turnColor = REF_LINE_TURN_COLOR;

      markers.push(makeSphere(REF_LINE_TURN_NS, 1000 + i * 2, h, sphereCenter, turnColor, 2, 2, 2));
      markers.push(
        makeArrow(
          REF_LINE_TURN_NS,
          1001 + i * 2,
          h,
          sphereCenter,
          arrowEnd,
          turnColor,
          0.5,
          0.9,
          1.2,
        ),
      );
    }

    return { markers };
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// routing_msgs.msg.RoutingInfo → MarkerArray (ns="routing", TEXT)
// 对齐 C++ planning_debug_tool PublishRouting()：在 routing 终点显示方向标识
// 位置暂用 vehicle 系原点上方 5m，待后续接入 localization 后改为真实终点位置
// ═══════════════════════════════════════════════════════════════════════════

const DIRECTION_NAMES: Record<number, string> = {
  1: "L",
  2: "R",
};

function getDirectionName(d: number): string {
  return DIRECTION_NAMES[d] ?? "S";
}

function getDirectionText(direction: number): string {
  const dir = getDirectionName(direction);
  return dir;
}

function getDirectionColor(_direction: number): Color {
  return { r: 1, g: 140 / 255, b: 0, a: 1 };
}

export const routingConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "routing_msgs.msg.RoutingInfo",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const direction = (m.direction as number) ?? 0;
    const totalDistance = (m.total_distance as number) ?? 0;
    const remainDistance = (m.remain_distance as number) ?? 0;

    const dirText = getDirectionText(direction);
    const color = getDirectionColor(direction);

    const frameId = normalizeVehicleFrameId(undefined);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);

    const text =
      remainDistance > 0
        ? `${dirText} (${remainDistance.toFixed(0)}m/${totalDistance.toFixed(0)}m)`
        : dirText;

    return {
      markers: [
        makeDeleteAll(frameId, stamp),
        makeText("routing", 0, h, 0, 0, 5, text, color, 2.5),
      ],
    };
  },
};

export const pncPlanningDebugPlotsConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "planning_msgs.msg.Planning",
  toSchemaName: "lichtblick.PlanningDebugPlots",
  converter(msg: unknown) {
    const m = msg as Obj;
    const charts = asObjArray((m.debug as Obj | undefined)?.charts);

    return {
      path: {
        sTheta: {
          x: getChartLineSeries(charts, 2, 0).x,
          tractorTheta: getChartLineSeries(charts, 2, 0).y,
          trailerTheta: getChartLineSeries(charts, 2, 1).y,
        },
        referenceTheta: {
          x: getChartLineSeries(charts, 2, 2).x,
          refTheta: getChartLineSeries(charts, 2, 2).y,
        },
        sKappa: {
          x: getChartLineSeries(charts, 3, 0).x,
          kappa: getChartLineSeries(charts, 3, 0).y,
        },
        referenceKappa: {
          x: getChartLineSeries(charts, 3, 1).x,
          refKappa: getChartLineSeries(charts, 3, 1).y,
          filterKappa: getChartLineSeries(charts, 3, 2).y,
        },
      },
      speed: {
        sT: {
          x: getChartLineSeries(charts, 5, 1).x,
          pathLength: getChartLineSeries(charts, 5, 1).y,
          qp: getChartLineSeries(charts, 5, 2).y,
          upperBound: getChartLineSeries(charts, 5, 3).y,
        },
        vT: {
          x: getChartLineSeries(charts, 6, 2).x,
          qp: getChartLineSeries(charts, 6, 2).y,
          speedBound: getChartLineSeries(charts, 6, 3).y,
        },
        aT: {
          x: getChartLineSeries(charts, 7, 0).x,
          dp: getChartLineSeries(charts, 7, 0).y,
          qp: getChartLineSeries(charts, 7, 1).y,
        },
        jerkT: {
          x: getChartLineSeries(charts, 8, 0).x,
          qp: getChartLineSeries(charts, 8, 0).y,
        },
      },
      debug: {
        regularBoundary: {
          x: getChartLineSeries(charts, 0, 0).x,
          laneBoundLeft: getChartLineSeries(charts, 0, 0).y,
          laneBoundRight: getChartLineSeries(charts, 0, 1).y,
          obstacleBoundLeft: getChartLineSeries(charts, 0, 2).y,
          obstacleBoundRight: getChartLineSeries(charts, 0, 3).y,
        },
        sLPath: {
          x: getChartLineSeries(charts, 1, 0).x,
          ocpRegular: getChartLineSeries(charts, 1, 0).y,
          targetL: getChartLineSeries(charts, 1, 1).y,
        },
        sLBounds: {
          x: getChartLineSeries(charts, 1, 2).x,
          laneLowerBound: getChartLineSeries(charts, 1, 2).y,
          laneUpperBound: getChartLineSeries(charts, 1, 3).y,
          obstacleLowerBound: getChartLineSeries(charts, 1, 4).y,
          obstacleUpperBound: getChartLineSeries(charts, 1, 5).y,
        },
        xYCenterline: {
          x: getChartLineSeries(charts, 4, 0).x,
          y: getChartLineSeries(charts, 4, 0).y,
        },
        xYPaths: {
          tractorX: getChartLineSeries(charts, 4, 1).x,
          tractorY: getChartLineSeries(charts, 4, 1).y,
          trailerX: getChartLineSeries(charts, 4, 2).x,
          trailerY: getChartLineSeries(charts, 4, 2).y,
        },
        xYBounds: {
          laneBoundLeftX: getChartLineSeries(charts, 4, 3).x,
          laneBoundLeftY: getChartLineSeries(charts, 4, 3).y,
          laneBoundRightX: getChartLineSeries(charts, 4, 4).x,
          laneBoundRightY: getChartLineSeries(charts, 4, 4).y,
          obstacleBoundLeftX: getChartLineSeries(charts, 4, 5).x,
          obstacleBoundLeftY: getChartLineSeries(charts, 4, 5).y,
          obstacleBoundRightX: getChartLineSeries(charts, 4, 6).x,
          obstacleBoundRightY: getChartLineSeries(charts, 4, 6).y,
        },
      },
    };
  },
};

export const pncControlDebugPlotsConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "control_msgs.msg.Control",
  toSchemaName: "lichtblick.ControlDebugPlots",
  converter(msg: unknown) {
    const m = msg as Obj;
    const debug = (m.debug as Obj | undefined) ?? {};
    const mpcSlDebug = (debug.mpc_sl_debug as Obj | undefined) ?? {};
    const trajectory = getTrajectorySeries(mpcSlDebug.resample_trajectory as Obj[] | undefined);

    return {
      tracking: {
        mpcSError: (mpcSlDebug.mpc_s_error as number) ?? 0,
        mpcLError: (mpcSlDebug.mpc_l_error as number) ?? 0,
        headingError: (mpcSlDebug.heading_error as number) ?? 0,
        lateralErrorRate: (mpcSlDebug.lateral_error_rate as number) ?? 0,
      },
      trajectory,
      latency: {
        controlCycleTimeMs: (debug.control_cycle_time as number) ?? 0,
        controlNodeCostTimeMs: (debug.control_node_cost_time as number) ?? 0,
        mpcCostTimeMs: (mpcSlDebug.cost_time as number) ?? 0,
        preDebugCostTimeMs: ((debug.pre_debug as Obj | undefined)?.cost_time as number) ?? 0,
        longitudinalCostTimeMs:
          ((debug.longitudinal_debug as Obj | undefined)?.cost_time as number) ?? 0,
        lateralCostTimeMs: ((debug.lateral_debug as Obj | undefined)?.cost_time as number) ?? 0,
        slMpcCostTimeMs: (mpcSlDebug.slmpc_cost_time as number) ?? 0,
        postDebugCostTimeMs: ((debug.post_debug as Obj | undefined)?.cost_time as number) ?? 0,
      },
    };
  },
};
