// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { timePolicy } from "@lichtblick/suite-base/util/timePolicy";

type Obj = Record<string, unknown>;

export type Point2 = { x: number; y: number };
export type MarkerColor = { r: number; g: number; b: number; a: number };
export type MarkerArrayLike = {
  markers?: unknown;
};

export type EmLanesMessageLike = {
  lane_info?: unknown;
};

export type LaneInfoLike = {
  lane_id?: unknown;
  width?: unknown;
  roadmark_id?: unknown;
  roadmark_type?: unknown;
  mark_center?: { x?: unknown; y?: unknown };
  pts_center?: unknown;
  curve_center?: {
    c0?: unknown;
    c1?: unknown;
    c2?: unknown;
    c3?: unknown;
    start?: unknown;
    end?: unknown;
  };
  hdmap_lane_data?: unknown;
};

export type LocalizationMessageLike = {
  global_localize_result?: {
    lane_level?: {
      lane_id?: unknown;
    };
  };
};

export type TrafficLightsMessageLike = {
  objects?: unknown;
};

export type TollAccessMessageLike = {
  toll_gate?: {
    barrier_arm_visible?: unknown;
    barrier_arm_raised?: unknown;
  };
};

export type LaneAnchor = {
  laneId: number;
  roadmarkType: number;
  hdLaneIds: number[];
  position: Point2;
  heading: number;
  width: number;
  textPosition: Point2;
};

export type TrafficControlAnchor = {
  laneId: number;
  hdLaneIds: number[];
  position: Point2;
  heading: number;
  width: number;
};

export const ROADMARK_TYPE_STOP_LINE = 5;
export const ROADMARK_TYPE_TOLL_STOP_LINE = 301;
export const TRAFFIC_LIGHT_ANCHOR_NAMESPACE = "traffic_light_anchor";
export const TOLL_GATE_ANCHOR_NAMESPACE = "toll_gate_anchor";
export const TRAFFIC_LIGHT_TIMEOUT_NS = timePolicy.trafficLight.durationNs;
export const TRAFFIC_LIGHT_RED: MarkerColor = { r: 1, g: 0, b: 0, a: 0.8 };
export const TRAFFIC_LIGHT_GREEN: MarkerColor = { r: 0, g: 1, b: 0, a: 0.8 };
export const TRAFFIC_LIGHT_YELLOW: MarkerColor = { r: 1, g: 0.8, b: 0, a: 0.85 };
export const TOLL_GATE_CLOSED: MarkerColor = { r: 1, g: 0.15, b: 0.15, a: 0.95 };
export const TOLL_GATE_OPEN: MarkerColor = { r: 0.1, g: 1, b: 0.2, a: 0.95 };
export const TOLL_GATE_UNKNOWN: MarkerColor = { r: 0.9, g: 0.9, b: 0.9, a: 0.7 };

export function collectLaneAnchors(
  emLanesMessage: EmLanesMessageLike | undefined,
  roadmarkType: number,
): LaneAnchor[] {
  const anchors: LaneAnchor[] = [];
  const laneInfos = Array.isArray(emLanesMessage?.lane_info)
    ? (emLanesMessage.lane_info as LaneInfoLike[])
    : [];

  for (const info of laneInfos) {
    const roadmarkId = Number(info.roadmark_id ?? 0);
    const currentRoadmarkType = Number(info.roadmark_type ?? 0);
    if (roadmarkId === 0 || currentRoadmarkType !== roadmarkType) {
      continue;
    }

    const centerLinePoints = getLaneCenterLinePoints(info);
    if (centerLinePoints.length < 2) {
      continue;
    }

    const markCenter = info.mark_center;
    const projection = projectPointOntoPolyline(centerLinePoints, {
      x: Number(markCenter?.x ?? 0),
      y: Number(markCenter?.y ?? 0),
    });
    if (!projection) {
      continue;
    }

    const width = Number(info.width ?? 1);
    const hdLaneIds = collectHdLaneIds(info);
    anchors.push({
      laneId: Number(info.lane_id ?? 0),
      roadmarkType: currentRoadmarkType,
      hdLaneIds,
      position: projection.position,
      heading: projection.heading,
      width: Number.isFinite(width) && width > 0 ? width : 1,
      textPosition: {
        x: Number(markCenter?.x ?? projection.position.x),
        y: Number(markCenter?.y ?? projection.position.y),
      },
    });
  }

  return anchors;
}

export function getLocalizationLaneId(localization: LocalizationMessageLike | undefined): number {
  return Number(localization?.global_localize_result?.lane_level?.lane_id ?? 0);
}

export function collectTrafficControlAnchors(
  markerArray: MarkerArrayLike | undefined,
  namespace?: string,
): TrafficControlAnchor[] {
  const markers = Array.isArray(markerArray?.markers) ? (markerArray.markers as Obj[]) : [];
  const anchors: TrafficControlAnchor[] = [];

  for (const marker of markers) {
    if (namespace != undefined && (marker.ns as string | undefined) !== namespace) {
      continue;
    }

    const scale = (marker.scale as Obj | undefined) ?? {};
    const position = ((marker.pose as Obj | undefined)?.position as Obj | undefined) ?? {};
    const orientation = ((marker.pose as Obj | undefined)?.orientation as Obj | undefined) ?? {};
    const meta = parseAnchorText((marker.text as string | undefined) ?? "");
    if (meta.laneId === 0) {
      continue;
    }
    anchors.push({
      laneId: meta.laneId,
      hdLaneIds: meta.hdLaneIds,
      position: {
        x: Number(position.x ?? 0),
        y: Number(position.y ?? 0),
      },
      heading: quatToYaw(orientation),
      width: Math.max(Number(scale.y ?? 1), 1),
    });
  }

  return anchors.filter(
    (anchor) =>
      Number.isFinite(anchor.position.x) &&
      Number.isFinite(anchor.position.y) &&
      Number.isFinite(anchor.heading) &&
      Number.isFinite(anchor.width),
  );
}

export function toTrafficControlAnchor(anchor: LaneAnchor): TrafficControlAnchor {
  return {
    laneId: anchor.laneId,
    hdLaneIds: anchor.hdLaneIds,
    position: anchor.position,
    heading: anchor.heading,
    width: anchor.width,
  };
}

export function formatTrafficControlAnchorText(anchor: TrafficControlAnchor): string {
  return `lane=${anchor.laneId};hd=${anchor.hdLaneIds.join(",")}`;
}

export function getTrafficLightStateLabel(type: number): string | undefined {
  switch (type) {
    case 0:
      return "RED";
    case 1:
      return "GREEN";
    case 2:
      return "YELLOW";
    default:
      return undefined;
  }
}

export function getTrafficLightStateColor(type: number): MarkerColor | undefined {
  switch (type) {
    case 0:
      return TRAFFIC_LIGHT_RED;
    case 1:
      return TRAFFIC_LIGHT_GREEN;
    case 2:
      return TRAFFIC_LIGHT_YELLOW;
    default:
      return undefined;
  }
}

export function findTrafficLightForAnchor(
  anchor: TrafficControlAnchor,
  trafficLightsMessage: TrafficLightsMessageLike | undefined,
  receiveTime: bigint | undefined,
  currentTime: bigint,
): { label: string; color: MarkerColor } | undefined {
  if (
    !trafficLightsMessage ||
    receiveTime == undefined ||
    currentTime < receiveTime ||
    currentTime - receiveTime > TRAFFIC_LIGHT_TIMEOUT_NS
  ) {
    return undefined;
  }

  const objects = Array.isArray(trafficLightsMessage.objects)
    ? (trafficLightsMessage.objects as Obj[])
    : [];
  for (const object of objects) {
    const version = ((object.box3d as Obj | undefined)?.version as string | undefined) ?? "";
    if (version === "") {
      continue;
    }
    const matchesLane = anchor.hdLaneIds.some((laneId) => versionHasLaneId(version, laneId));
    if (!matchesLane) {
      continue;
    }

    const rawType = (object.type as Obj | undefined)?.type;
    const type = typeof rawType === "number" ? rawType : -1;
    const label = getTrafficLightStateLabel(type);
    const color = getTrafficLightStateColor(type);
    if (label && color) {
      return { label, color };
    }
  }
  return undefined;
}

function versionHasLaneId(version: string, laneId: number): boolean {
  return version
    .split(",")
    .map((part) => Number(part.trim()))
    .some((currentLaneId) => Number.isFinite(currentLaneId) && currentLaneId === laneId);
}

export function getTollGateState(tollAccessMessage: TollAccessMessageLike | undefined): {
  label: string;
  color: MarkerColor;
  visible: number;
  raised: number;
  isRenderable: boolean;
} {
  const visible = toNumericFlag(tollAccessMessage?.toll_gate?.barrier_arm_visible);
  const raised = toNumericFlag(tollAccessMessage?.toll_gate?.barrier_arm_raised);
  if (visible !== 1) {
    return { label: "UNKNOWN", color: TOLL_GATE_UNKNOWN, visible, raised, isRenderable: false };
  }
  if (raised === 1) {
    return { label: "OPEN", color: TOLL_GATE_OPEN, visible, raised, isRenderable: true };
  }
  return { label: "CLOSED", color: TOLL_GATE_CLOSED, visible, raised, isRenderable: true };
}

function toNumericFlag(raw: unknown): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (typeof raw === "string") {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (raw != undefined && typeof raw === "object") {
    for (const value of Object.values(raw as Obj)) {
      if (typeof value === "number" && Number.isFinite(value)) {
        return value;
      }
      if (typeof value === "string") {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) {
          return parsed;
        }
      }
    }
  }
  return 0;
}

export function rotateAround(
  origin: { x: number; y: number; z: number },
  yaw: number,
  dx: number,
  dy: number,
  dz = 0,
): {
  x: number;
  y: number;
  z: number;
} {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return {
    x: origin.x + dx * cos - dy * sin,
    y: origin.y + dx * sin + dy * cos,
    z: origin.z + dz,
  };
}

export function yawToQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  const half = yaw * 0.5;
  return { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) };
}

function quatToYaw(orientation: Obj | undefined): number {
  const z = Number(orientation?.z ?? 0);
  const w = Number(orientation?.w ?? 1);
  return 2 * Math.atan2(z, w);
}

function parseAnchorText(text: string): { laneId: number; hdLaneIds: number[] } {
  const laneMatch = text.match(/(?:^|;)lane=([^;]+)/);
  const hdMatch = text.match(/(?:^|;)hd=([^;]+)/);
  const laneId = Number(laneMatch?.[1] ?? 0);
  const hdLaneIds =
    hdMatch?.[1]
      ?.split(",")
      .map((part) => Number(part.trim()))
      .filter((currentLaneId) => Number.isFinite(currentLaneId) && currentLaneId !== 0) ?? [];
  return { laneId: Number.isFinite(laneId) ? laneId : 0, hdLaneIds };
}

function collectHdLaneIds(info: LaneInfoLike): number[] {
  const sections = Array.isArray(info.hdmap_lane_data) ? (info.hdmap_lane_data as Obj[]) : [];
  return sections
    .map((section) => Number(section.lane_id ?? 0))
    .filter((laneId) => Number.isFinite(laneId) && laneId !== 0);
}

function getLaneCenterLinePoints(info: LaneInfoLike): Point2[] {
  const ptsCenter = toPoint2List(info.pts_center);
  if (ptsCenter.length > 0) {
    return downsampleCenterLinePoints(ptsCenter, 5);
  }
  return sampleCenterCurve(info.curve_center);
}

function toPoint2List(points: unknown): Point2[] {
  if (!Array.isArray(points)) {
    return [];
  }
  return points
    .map((point) => {
      const currentPoint = point as Obj;
      return {
        x: Number(currentPoint.x ?? 0),
        y: Number(currentPoint.y ?? 0),
      };
    })
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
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

function sampleCenterCurve(curve: LaneInfoLike["curve_center"]): Point2[] {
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
