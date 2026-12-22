// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

import { fromNanoSec, toNanoSec } from "@lichtblick/rostime";
import { MessageEvent } from "@lichtblick/suite";

import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { SceneExtension } from "../SceneExtension";
import { Marker, MarkerAction, MarkerType } from "../ros";
import { Markers } from "./Markers";
import { TRAFFIC_LIGHT_TIMEOUT_NS } from "./TrafficControlShared";

const TOPIC_NAME = "traffic_signal_stop_lines";
const REF_LINES_TOPIC = "/pnc/ref_lines";
const TRAFFIC_LIGHTS_TOPIC = "/perception/nn/tlr";
const TOLL_ACCESS_TOPIC = "/perception/nn/tan";
const VEHICLE_FRAME_ID = "vehicle";
const ZERO_TIME = fromNanoSec(0n);

const ROADMARK_TYPE_STOP_LINE = 5;
const ROADMARK_TYPE_TOLL_STOP_LINE = 301;

const STOP_LINE_COLOR = { r: 1, g: 1, b: 1, a: 1 };
const CLOSED_BARRIER_COLOR = { r: 1, g: 0, b: 0, a: 1 };
const OPEN_BARRIER_COLOR = { r: 0, g: 1, b: 0, a: 1 };
const TRAFFIC_LIGHT_RED = { r: 1, g: 0, b: 0, a: 0.5 };
const TRAFFIC_LIGHT_GREEN = { r: 0, g: 1, b: 0, a: 0.5 };
const TRAFFIC_LIGHT_YELLOW = { r: 1, g: 0.8, b: 0, a: 0.7 };
const STOP_LINE_TEXT_COLOR = { r: 1, g: 1, b: 1, a: 0.4 };

type Point2 = { x: number; y: number };

type RefLinesMessageLike = {
  reference_lines?: unknown;
};

type ReferenceLineLike = {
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
  reference_points?: unknown;
  hdmap_lane_data?: unknown;
};

type TrafficLightsMessageLike = {
  objects?: unknown;
};

type TollAccessMessageLike = {
  toll_gate?: {
    barrier_arm_visible?: unknown;
    barrier_arm_raised?: unknown;
  };
};

type StopLineState = {
  laneId: number;
  roadmarkType: number;
  position: Point2;
  heading: number;
  width: number;
  textPosition: Point2;
  stopLineColor: { r: number; g: number; b: number; a: number };
  trafficLightColor?: { r: number; g: number; b: number; a: number };
};

export class TrafficSignalStopLines extends SceneExtension {
  public static extensionId = "foxglove.TrafficSignalStopLines";

  #latestRefLines:
    | {
        message: RefLinesMessageLike;
        receiveTime: bigint;
      }
    | undefined;

  #latestTrafficLights:
    | {
        message: TrafficLightsMessageLike;
        receiveTime: bigint;
      }
    | undefined;

  #latestTollAccess:
    | {
        message: TollAccessMessageLike;
        receiveTime: bigint;
      }
    | undefined;

  #lastPublishedSignature: string | undefined;

  public constructor(renderer: IRenderer, name: string = TrafficSignalStopLines.extensionId) {
    super(name, renderer);
  }

  public override getSubscriptions(): readonly AnyRendererSubscription[] {
    return [
      {
        type: "topic",
        topicName: REF_LINES_TOPIC,
        subscription: {
          handler: this.#handleRefLines,
          shouldSubscribe: () => true,
        },
      },
      {
        type: "topic",
        topicName: TRAFFIC_LIGHTS_TOPIC,
        subscription: {
          handler: this.#handleTrafficLights,
          shouldSubscribe: () => true,
        },
      },
      {
        type: "topic",
        topicName: TOLL_ACCESS_TOPIC,
        subscription: {
          handler: this.#handleTollAccess,
          shouldSubscribe: () => true,
        },
      },
    ];
  }

  public override removeAllRenderables(): void {
    this.#latestRefLines = undefined;
    this.#latestTrafficLights = undefined;
    this.#latestTollAccess = undefined;
    this.#lastPublishedSignature = undefined;
  }

  public override startFrame(): void {
    this.#publishDerivedMarkers(this.renderer.currentTime);
  }

  #handleRefLines = (messageEvent: MessageEvent): void => {
    this.#latestRefLines = {
      message: messageEvent.message as RefLinesMessageLike,
      receiveTime: toNanoSec(messageEvent.receiveTime),
    };
  };

  #handleTrafficLights = (messageEvent: MessageEvent): void => {
    this.#latestTrafficLights = {
      message: messageEvent.message as TrafficLightsMessageLike,
      receiveTime: toNanoSec(messageEvent.receiveTime),
    };
  };

  #handleTollAccess = (messageEvent: MessageEvent): void => {
    this.#latestTollAccess = {
      message: messageEvent.message as TollAccessMessageLike,
      receiveTime: toNanoSec(messageEvent.receiveTime),
    };
  };

  #publishDerivedMarkers(currentTime: bigint): void {
    const markers = this.renderer.sceneExtensions.get(Markers.extensionId);
    if (!(markers instanceof Markers)) {
      return;
    }

    const refLinesState = this.#latestRefLines;
    if (!refLinesState && this.#lastPublishedSignature == undefined) {
      return;
    }

    const trafficLightsState = this.#latestTrafficLights;
    const tollAccessState = this.#latestTollAccess;
    const stopLines = collectStopLineStates(
      refLinesState?.message,
      trafficLightsState,
      tollAccessState?.message,
      currentTime,
    );
    const signature = buildSignature(
      refLinesState?.receiveTime,
      trafficLightsState?.receiveTime,
      tollAccessState?.receiveTime,
      currentTime,
      stopLines,
    );

    if (signature === this.#lastPublishedSignature) {
      const topicMarkers = markers.renderables.get(TOPIC_NAME);
      if (topicMarkers) {
        topicMarkers.userData.receiveTime = currentTime;
      }
      return;
    }

    const receiveTime = refLinesState?.receiveTime ?? currentTime;
    markers.addMarkerArray(TOPIC_NAME, buildMarkers(receiveTime, stopLines), receiveTime);
    this.#lastPublishedSignature = signature;
  }
}

function collectStopLineStates(
  refLinesMessage: RefLinesMessageLike | undefined,
  trafficLightsState:
    | {
        message: TrafficLightsMessageLike;
        receiveTime: bigint;
      }
    | undefined,
  tollAccessMessage: TollAccessMessageLike | undefined,
  currentTime: bigint,
): StopLineState[] {
  const trafficLightMap = buildTrafficLightMap(trafficLightsState, currentTime);
  const stopLines: StopLineState[] = [];

  for (const refLine of getReferenceLines(refLinesMessage)) {
    const roadmarkId = Number(refLine.roadmark_id ?? 0);
    const roadmarkType = Number(refLine.roadmark_type ?? 0);
    if (
      roadmarkId === 0 ||
      (roadmarkType !== ROADMARK_TYPE_STOP_LINE && roadmarkType !== ROADMARK_TYPE_TOLL_STOP_LINE)
    ) {
      continue;
    }

    const centerLinePoints = getCenterLinePoints(refLine);
    if (centerLinePoints.length < 2) {
      continue;
    }

    const markCenter = refLine.mark_center;
    const projection = projectPointOntoPolyline(centerLinePoints, {
      x: Number(markCenter?.x ?? 0),
      y: Number(markCenter?.y ?? 0),
    });
    if (!projection) {
      continue;
    }

    const width = Number(refLine.width ?? 1);

    stopLines.push({
      laneId: Number(refLine.lane_id ?? 0),
      roadmarkType,
      position: projection.position,
      heading: projection.heading,
      width: Number.isFinite(width) && width > 0 ? width : 1,
      textPosition: {
        x: Number(markCenter?.x ?? projection.position.x),
        y: Number(markCenter?.y ?? projection.position.y),
      },
      stopLineColor: getStopLineColor(roadmarkType, tollAccessMessage),
      trafficLightColor: getTrafficLightColorForLine(refLine, trafficLightMap),
    });
  }

  return stopLines;
}

function getReferenceLines(refLinesMessage: RefLinesMessageLike | undefined): ReferenceLineLike[] {
  return Array.isArray(refLinesMessage?.reference_lines)
    ? (refLinesMessage.reference_lines as ReferenceLineLike[])
    : [];
}

function toReferencePoints(referencePoints: unknown): Point2[] {
  if (!Array.isArray(referencePoints)) {
    return [];
  }
  return referencePoints
    .map((point) => {
      const p = point as { x?: unknown; y?: unknown } | undefined;
      return {
        x: Number(p?.x ?? 0),
        y: Number(p?.y ?? 0),
      };
    })
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
}

function getCenterLinePoints(refLine: ReferenceLineLike): Point2[] {
  const ptsCenter = toReferencePoints(refLine.pts_center);
  if (ptsCenter.length > 0) {
    return downsampleCenterLinePoints(ptsCenter, 5);
  }

  return sampleCenterCurve(refLine.curve_center);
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

function sampleCenterCurve(
  curve:
    | {
        c0?: unknown;
        c1?: unknown;
        c2?: unknown;
        c3?: unknown;
        start?: unknown;
        end?: unknown;
      }
    | undefined,
): Point2[] {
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

function buildTrafficLightMap(
  trafficLightsState:
    | {
        message: TrafficLightsMessageLike;
        receiveTime: bigint;
      }
    | undefined,
  currentTime: bigint,
): Map<string, { r: number; g: number; b: number; a: number }> {
  const map = new Map<string, { r: number; g: number; b: number; a: number }>();
  if (
    !trafficLightsState ||
    currentTime < trafficLightsState.receiveTime ||
    currentTime - trafficLightsState.receiveTime > TRAFFIC_LIGHT_TIMEOUT_NS
  ) {
    return map;
  }

  const objects = Array.isArray(trafficLightsState.message.objects)
    ? trafficLightsState.message.objects
    : [];

  for (const obj of objects as Record<string, unknown>[]) {
    const version = (obj.box3d as { version?: unknown } | undefined)?.version;
    const laneIds = typeof version === "string" ? version : "";
    if (!laneIds || map.has(laneIds)) {
      continue;
    }

    const type = Number((obj.type as { type?: unknown } | undefined)?.type ?? -1);
    const color = getTrafficLightColor(type);
    if (color) {
      map.set(laneIds, color);
    }
  }

  return map;
}

function getTrafficLightColor(
  type: number,
): { r: number; g: number; b: number; a: number } | undefined {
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

function getStopLineColor(
  roadmarkType: number,
  tollAccessMessage: TollAccessMessageLike | undefined,
): { r: number; g: number; b: number; a: number } {
  if (roadmarkType !== ROADMARK_TYPE_TOLL_STOP_LINE) {
    return STOP_LINE_COLOR;
  }

  const tollGate = tollAccessMessage?.toll_gate;
  const visible = Number(tollGate?.barrier_arm_visible ?? 0);
  const raised = Number(tollGate?.barrier_arm_raised ?? 0);
  if (visible === 1 && raised === 0) {
    return CLOSED_BARRIER_COLOR;
  }
  if (visible === 1 && raised === 1) {
    return OPEN_BARRIER_COLOR;
  }
  return STOP_LINE_COLOR;
}

function getTrafficLightColorForLine(
  refLine: ReferenceLineLike,
  trafficLightMap: ReadonlyMap<string, { r: number; g: number; b: number; a: number }>,
): { r: number; g: number; b: number; a: number } | undefined {
  const sections = Array.isArray(refLine.hdmap_lane_data)
    ? (refLine.hdmap_lane_data as { lane_id?: unknown }[])
    : [];

  for (const [laneIds, color] of trafficLightMap.entries()) {
    for (const section of sections) {
      const laneIdNeedle = `${Number(section.lane_id ?? 0)},`;
      if (laneIds.includes(laneIdNeedle)) {
        return color;
      }
    }
  }

  return undefined;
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

    const t = clamp(((target.x - start.x) * dx + (target.y - start.y) * dy) / lenSq, 0, 1);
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function buildSignature(
  refLinesReceiveTime: bigint | undefined,
  trafficLightsReceiveTime: bigint | undefined,
  tollAccessReceiveTime: bigint | undefined,
  currentTime: bigint,
  stopLines: readonly StopLineState[],
): string {
  const trafficFresh =
    trafficLightsReceiveTime != undefined &&
    currentTime >= trafficLightsReceiveTime &&
    currentTime - trafficLightsReceiveTime <= TRAFFIC_LIGHT_TIMEOUT_NS;
  const stopLinePart = stopLines
    .map((stopLine) =>
      [
        stopLine.laneId,
        stopLine.roadmarkType,
        stopLine.position.x.toFixed(3),
        stopLine.position.y.toFixed(3),
        stopLine.heading.toFixed(3),
        stopLine.width.toFixed(3),
        stopLine.stopLineColor.r,
        stopLine.stopLineColor.g,
        stopLine.stopLineColor.b,
        stopLine.trafficLightColor?.r ?? -1,
        stopLine.trafficLightColor?.g ?? -1,
        stopLine.trafficLightColor?.b ?? -1,
      ].join(":"),
    )
    .join("|");

  return [
    refLinesReceiveTime ?? 0n,
    trafficLightsReceiveTime ?? 0n,
    trafficFresh ? 1 : 0,
    tollAccessReceiveTime ?? 0n,
    stopLinePart,
  ].join("/");
}

function buildMarkers(receiveTime: bigint, stopLines: readonly StopLineState[]): Marker[] {
  const stamp = fromNanoSec(receiveTime);
  const markers: Marker[] = [makeDeleteAllMarker(stamp)];
  let id = 1;

  for (const stopLine of stopLines) {
    markers.push(makeStopLineMarker(stamp, id++, stopLine));
    markers.push(makeStopLineTextMarker(stamp, id++, stopLine));
    if (stopLine.trafficLightColor) {
      markers.push(makeTrafficLightMarker(stamp, id++, stopLine));
    }
  }

  return markers;
}

function makeDeleteAllMarker(stamp: ReturnType<typeof fromNanoSec>): Marker {
  return {
    header: { frame_id: VEHICLE_FRAME_ID, stamp },
    ns: "",
    id: 0,
    type: MarkerType.ARROW,
    action: MarkerAction.DELETEALL,
    pose: {
      position: { x: 0, y: 0, z: 0 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
    scale: { x: 0, y: 0, z: 0 },
    color: { r: 0, g: 0, b: 0, a: 0 },
    lifetime: ZERO_TIME,
    frame_locked: false,
    points: [],
    colors: [],
    text: "",
    mesh_resource: "",
    mesh_use_embedded_materials: false,
  };
}

function makeStopLineMarker(
  stamp: ReturnType<typeof fromNanoSec>,
  id: number,
  stopLine: StopLineState,
): Marker {
  return {
    header: { frame_id: VEHICLE_FRAME_ID, stamp },
    ns: "stop_line",
    id,
    type: MarkerType.CUBE,
    action: MarkerAction.ADD,
    pose: {
      position: { x: stopLine.position.x, y: stopLine.position.y, z: 0 },
      orientation: yawToQuat(stopLine.heading),
    },
    scale: { x: 0.3, y: stopLine.width, z: 4 },
    color: stopLine.stopLineColor,
    lifetime: ZERO_TIME,
    frame_locked: false,
    points: [],
    colors: [],
    text: "",
    mesh_resource: "",
    mesh_use_embedded_materials: false,
  };
}

function makeStopLineTextMarker(
  stamp: ReturnType<typeof fromNanoSec>,
  id: number,
  stopLine: StopLineState,
): Marker {
  return {
    header: { frame_id: VEHICLE_FRAME_ID, stamp },
    ns: "stop_line_info",
    id,
    type: MarkerType.TEXT_VIEW_FACING,
    action: MarkerAction.ADD,
    pose: {
      position: { x: stopLine.textPosition.x, y: stopLine.textPosition.y, z: 0 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
    scale: { x: 0.1, y: 1, z: 1 },
    color: STOP_LINE_TEXT_COLOR,
    lifetime: ZERO_TIME,
    frame_locked: false,
    points: [],
    colors: [],
    text: "STOP_LINE",
    mesh_resource: "",
    mesh_use_embedded_materials: false,
  };
}

function makeTrafficLightMarker(
  stamp: ReturnType<typeof fromNanoSec>,
  id: number,
  stopLine: StopLineState,
): Marker {
  return {
    header: { frame_id: VEHICLE_FRAME_ID, stamp },
    ns: "traffic_light",
    id,
    type: MarkerType.SPHERE,
    action: MarkerAction.ADD,
    pose: {
      position: { x: stopLine.position.x, y: stopLine.position.y, z: 3 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
    scale: { x: 2, y: 2, z: 2 },
    color: stopLine.trafficLightColor!,
    lifetime: ZERO_TIME,
    frame_locked: false,
    points: [],
    colors: [],
    text: "",
    mesh_resource: "",
    mesh_use_embedded_materials: false,
  };
}

function yawToQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  const half = yaw * 0.5;
  return { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) };
}
