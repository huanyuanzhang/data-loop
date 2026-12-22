// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 感知障碍物 → visualization_msgs.msg.MarkerArray
// 按元素类型细分 ns（box / edge / label / velocity / ...），在 3D 面板获得独立显隐子开关。
//
// perception_nn_msgs.msg.Objects / Boxes3D
// perception_em_msgs.msg.EmObstacles / PredictionObstacles / SensorFrameMessage
// perception_em_msgs.msg.OccObstacles / OccPolygons / PredictionLeadVehicles / TrailerDetection
// canbus_sensor_msgs.msg.Objects

import Logger from "@lichtblick/log";
import { toNanoSec } from "@lichtblick/rostime";
import type { MessageEvent, RegisterMessageConverterArgs } from "@lichtblick/suite";
import { getEffectiveEventTime } from "@lichtblick/suite-base/util/messageTime";
import { timePolicy } from "@lichtblick/suite-base/util/timePolicy";

import {
  HEADING_ARROW_COLOR,
  LEAD_TRACTOR_COLOR,
  LEAD_TRAILER_COLOR,
  FUSION_OCC_POLYGON_COLOR,
  FUSION_OCC_LABEL_COLOR,
  FUSION_OCC_VELOCITY_COLOR,
  NN_COLORS,
  OCC_POLYGON_COLOR,
  OCC_TARGET_POLYGON_COLOR,
  OBSTACLE_LABEL_COLOR,
  PLANNING_PATH_COLOR,
  PREDICTION_BOX_COLOR,
  SAFETY_VIRTUAL_SCENE_PREDICTION_COLOR,
  SENSOR_FRAME_RADAR_COLOR,
  TRAILER_DETECT_BODY_COLOR,
  TRAILER_DETECT_HEAD_COLOR,
  VOCC_POLYGON_COLOR,
} from "./colors";
import { normalizeVehicleFrameId } from "./coordinateFrames";
import {
  type Color,
  type Obj,
  type Vec3,
  colorForObstacle,
  colorForType,
  makeArrow,
  makeBoxEdges,
  makeCube,
  makeDelete,
  makeDeleteAll,
  makeHeader,
  makeLineLoop,
  makeLineStrip,
  makeSphereList,
  makeText,
  makeTriangleList,
  makeWideLineStrip,
  speedToTrajectoryColor,
  withAlpha,
} from "./markerHelpers";
import {
  colorForTaxonomyObstacle,
  getLegacyObjectSubTypeName,
  getNnObjectTypeName,
  getObjectSubTypeName,
  getObjectTypeName,
  readEnumValue,
  resolveObjectTaxonomy,
  type ObjectTaxonomyContext,
} from "./objectTaxonomy";
import { updatePerceptionObstacleCache } from "./obstacleDecisionCache";

const log = Logger.getLogger(__filename);

type ObjectFilterConfig = {
  enabled?: boolean;
  field?: string;
  operator?: ">" | ">=" | "=" | "<=" | "<";
  value?: number;
};
type DebugObstacleTopicConfig = {
  showDebugObstacles?: boolean;
};

export function shouldShowDebugObstacle(
  event: { topicConfig?: unknown },
  isDebugObstacleValue: unknown,
): boolean {
  const showDebugObstacles =
    (event.topicConfig as DebugObstacleTopicConfig | undefined)?.showDebugObstacles === true;
  if (!showDebugObstacles || isDebugObstacleValue === undefined || isDebugObstacleValue === null) {
    return true;
  }
  return Number(isDebugObstacleValue) === 1;
}
type SensorFrameSource = "lidar" | "radar" | "lod" | "fuod" | "generic";
type CachedSensorFrameLayer = {
  source: SensorFrameSource;
  frameId: string;
  // Business time is retained for the emitted Marker header. Cache lifetime
  // deliberately uses the playback timeline so independent source clocks
  // cannot retire one another's layers.
  stamp: unknown;
  receiveTimeNs: bigint;
  objectsByKey: Map<string, CachedSensorFrameObject>;
};
type CachedSensorFrameObject = {
  object: Obj;
  lastReceivedTimeNs: bigint;
  taxonomy: ObjectTaxonomyContext;
};
type RadarSlot = { object?: Obj; sourceKey?: string };
type SensorFrameMarkerIdentity = { ns: string; id: number };

function getNestedObjectValue(object: Obj, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    return value != undefined && typeof value === "object" ? (value as Obj)[key] : undefined;
  }, object);
}

function passesObjectFilter(value: unknown, filter: ObjectFilterConfig): boolean {
  const actual = Number(value);
  const expected = Number(filter.value);
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) {
    return false;
  }
  switch (filter.operator ?? ">") {
    case ">":
      return actual > expected;
    case ">=":
      return actual >= expected;
    case "=":
      return actual === expected;
    case "<=":
      return actual <= expected;
    case "<":
      return actual < expected;
  }
}

function filterNnObjects(
  objects: Obj[],
  event: { topic: string; topicConfig?: unknown },
  arrayField: string,
): Obj[] {
  const filter = (event.topicConfig as { objectFilter?: ObjectFilterConfig } | undefined)
    ?.objectFilter;
  const configuredField = filter?.field?.trim();
  if (!filter?.enabled || !configuredField || filter.value == undefined) {
    return objects;
  }

  let relativeField = configuredField;
  const topicPrefix = `${event.topic}.`;
  if (relativeField.startsWith(topicPrefix)) {
    relativeField = relativeField.slice(topicPrefix.length);
  } else if (relativeField.startsWith("/")) {
    return [];
  }
  // Message paths address array elements as `objects[0].score` or
  // `objects[:].score`. Apply the selected item field to every model object.
  const arrayPrefix = new RegExp(`^${arrayField}\\[[^\\]]+\\]\\.?`);
  if (relativeField.startsWith(`${arrayField}.`)) {
    relativeField = relativeField.slice(arrayField.length + 1);
  } else {
    relativeField = relativeField.replace(arrayPrefix, "");
  }
  if (!relativeField) {
    return [];
  }

  return objects.filter((object) =>
    passesObjectFilter(getNestedObjectValue(object, relativeField), filter),
  );
}

export function getObstacleSubTypeName(subType: number): string {
  return getLegacyObjectSubTypeName(subType);
}

function getObstacleTypeName(type: number): string {
  return getObjectTypeName(type, { version: "legacy" });
}

function extractEnumValue(raw: unknown, innerKey: string): number {
  return readEnumValue(raw, innerKey);
}

const warnedTaxonomyDiagnostics = new Set<string>();

function resolveMessageTaxonomy(message: Obj): ObjectTaxonomyContext {
  const taxonomy = resolveObjectTaxonomy(message.common_header);
  if (taxonomy.diagnostic != undefined) {
    const diagnosticKey = `${taxonomy.diagnostic}:${taxonomy.rawVersion ?? ""}`;
    if (!warnedTaxonomyDiagnostics.has(diagnosticKey)) {
      warnedTaxonomyDiagnostics.add(diagnosticKey);
      log.warn(
        `Unsupported perception taxonomy version ${JSON.stringify(taxonomy.rawVersion)} ` +
          `(${taxonomy.diagnostic}); falling back to legacy mapping`,
      );
    }
  }
  return taxonomy;
}

function getEmObstacleMessageSourceName(source: number): string {
  switch (source) {
    case 0:
      return "HOST";
    case 1:
      return "V2X";
    case 2:
      return "FUSION";
    default:
      return `SRC_${source}`;
  }
}

function speedToVelocityArrowColor(speed: number): Color {
  return withAlpha(speedToTrajectoryColor(Math.max(0, speed)), OBSTACLE_VELOCITY_ARROW_ALPHA);
}

function getVelocityArrowLength(
  speed: number,
  scale = OBSTACLE_VELOCITY_ARROW_SCALE,
  maxLength = OBSTACLE_VELOCITY_ARROW_MAX_LENGTH,
): number {
  return Math.min(maxLength, Math.max(OBSTACLE_VELOCITY_ARROW_MIN_LENGTH, speed * scale));
}

// 透明度规范：填充盒 0.45，棱边/轮廓 1.0，矢量/label 保持高可见性
const FILL_ALPHA = 0.45;
const EDGE_ALPHA = 1;
const EM_BOX_FILL_ALPHA = 0.2;
const NN_BOX_FILL_ALPHA = 0.2;
const PREDICTION_BOX_FILL_ALPHA = 0.7;
// OCC footprint 只有二维轮廓 + 半透明填充，没有 3D 包围盒，需要更高 alpha 才能看清占用区域
const OCC_FILL_ALPHA = 0.45;
// NN_FILL_COLOR 已迁移至 ./colors.ts（NN_COLORS.DEFAULT）
const NN_FILL_COLOR = NN_COLORS.DEFAULT;
const PLANNING_PATH_STYLE_COLOR: Color = PLANNING_PATH_COLOR;
const DEFAULT_PREDICTION_TRAJECTORY_WIDTH = 0.85;
const DEFAULT_PREDICTION_TRAJECTORY_ALPHA = 1;
const OBSTACLE_PREDICTION_TRAJECTORY_WIDTH = 0.6;
const OBSTACLE_PREDICTION_TRAJECTORY_ALPHA = 0.6;
const OBSTACLE_PREDICTION_TRAJECTORY_STYLE = {
  width: OBSTACLE_PREDICTION_TRAJECTORY_WIDTH,
  alpha: OBSTACLE_PREDICTION_TRAJECTORY_ALPHA,
};
export const SAFETY_VIRTUAL_SCENE_PREDICTION_TOPIC = "/pnc/safety/virtual_scene/prediction";
const OBSTACLE_LABEL_FONT_SIZE = 10;
const LARGE_OBSTACLE_LABEL_MAX_DIMENSION = 4;
const LARGE_OBSTACLE_LABEL_FOOTPRINT_AREA = 6;
const SENSOR_FRAME_LABEL_FONT_SIZE = 10;
const TRAILER_LABEL_FONT_SIZE = 10;
const TRAILER_STATUS_LABEL_FONT_SIZE = 10;
const OBSTACLE_VELOCITY_ARROW_SCALE = 0.45;
const OBSTACLE_VELOCITY_ARROW_MAX_LENGTH = 6;
const OBSTACLE_VELOCITY_ARROW_MIN_LENGTH = 0.8;
const OBSTACLE_VELOCITY_ARROW_ALPHA = 0.96;
const OBSTACLE_VELOCITY_ARROW_SHAFT_DIAMETER = 0.24;
const OBSTACLE_VELOCITY_ARROW_HEAD_DIAMETER = 0.5;
const OBSTACLE_VELOCITY_ARROW_HEAD_LENGTH = 0.3;
const RADAR_SLOT_MATCH_DISTANCE_SQ = 9 * 9;
const SENSOR_FRAME_RADAR_SPHERE_DIAMETER = 0.32;
const SENSOR_FRAME_RADAR_ARROW_SCALE = 0.45;
const SENSOR_FRAME_RADAR_ARROW_MAX_LENGTH = 4;
const SENSOR_FRAME_RADAR_ARROW_MIN_LENGTH = 0.35;
const SENSOR_FRAME_RADAR_ARROW_SHAFT_DIAMETER = 0.36;
const SENSOR_FRAME_RADAR_ARROW_HEAD_DIAMETER = 0.68;
const SENSOR_FRAME_RADAR_ARROW_HEAD_LENGTH = 0.42;
const SENSOR_FRAME_LIDAR_FILL_ALPHA = 0.8;
const SENSOR_FRAME_LIDAR_EDGE_ALPHA = 1;
const SENSOR_FRAME_LIDAR_LABEL_COLOR: Color = { r: 0.92, g: 0.98, b: 1, a: 0.96 };
const SENSOR_FRAME_RADAR_LABEL_COLOR: Color = { r: 1, g: 0.86, b: 0.26, a: 0.98 };
const LEAD_TRACTOR_REAR_TO_BACK_METERS = 1.454;
const LEAD_TRACTOR_LENGTH_METERS = 7.975;
const LEAD_TRACTOR_WIDTH_METERS = 2.55;
const LEAD_TRACTOR_HEIGHT_METERS = 3.95;
const LEAD_FRONT_EDGE_TO_CENTER_METERS = 3.9875;
const LEAD_REAR_AXLE_TO_CENTER_METERS = 2.5335;
const LEAD_TRACTOR_REAR_AXLE_TO_HITCH_METERS = 0.3;
const LEAD_TRAILER_MIN_LENGTH_METERS = 0.1;

export const LEAD_VEHICLE_PREDICTION_TOPIC = "/perception/em/predictionleadervehicle";
export const SLAVE_LEAD_VEHICLE_PREDICTION_TOPIC = "/slave/perception/em/predictionleadervehicle";

function normalizeAbsoluteTopicName(topic: string): string {
  return `/${topic.replace(/^\/+/, "")}`;
}

export function isLeadVehiclePredictionTopic(topic: string): boolean {
  const normalized = normalizeAbsoluteTopicName(topic);
  return (
    normalized === LEAD_VEHICLE_PREDICTION_TOPIC ||
    normalized === SLAVE_LEAD_VEHICLE_PREDICTION_TOPIC
  );
}

// ── Fusion OCC（/perception/nn/fusion_occ，SensorFrameMessage）──────────────
// 与 inner obstacles 共用 schema，但语义是融合占用跟踪：只消费 objects，
// 每帧全量刷新，不进入 SensorFrame 多来源缓存 / Radar 槽位 / TTL。
export const FUSION_OCC_TOPIC = "/perception/nn/fusion_occ";
const FUSION_OCC_NAMESPACE = {
  polygon: "fusion_occ/polygon",
  velocity: "fusion_occ/velocity",
  label: "fusion_occ/label",
} as const;
// 静止判定阈值（m/s）：低于该速度不绘制箭头，避免零长度 marker。
const FUSION_OCC_MIN_ARROW_SPEED = 0.1;
// 箭头长度 = 速度 × 比例，封顶让远处目标仍可读；下限保证可见。
const FUSION_OCC_ARROW_SPEED_SCALE = 0.45;
const FUSION_OCC_ARROW_MAX_LENGTH = 4;
const FUSION_OCC_ARROW_MIN_LENGTH = 0.35;

export function isFusionOccTopic(topic: string): boolean {
  return normalizeAbsoluteTopicName(topic) === FUSION_OCC_TOPIC;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

// 读取 Vector3D 字段，任一分量非有限时整体视为缺失。
function finiteVec3(value: unknown): Vec3 | undefined {
  if (value == undefined || typeof value !== "object") {
    return undefined;
  }
  const v = value as Obj;
  const x = v.x;
  const y = v.y;
  const z = v.z;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) {
    return undefined;
  }
  return { x, y, z };
}

function renderFusionOccObjects(markers: Obj[], header: Obj, objects: Obj[]): void {
  objects.forEach((obj, idx) => {
    const center = finiteVec3(obj.center);
    const velocity = finiteVec3(obj.velocity);

    // polygon: 保留原始 z 的闭合线环；少于三点的输入按折线/跳过降级。
    const polygonPoints = ((obj.polygon as Obj[] | undefined) ?? [])
      .map((point) => finiteVec3(point))
      .filter((point): point is Vec3 => point != undefined);
    if (polygonPoints.length >= 3) {
      markers.push(
        makeLineLoop(
          FUSION_OCC_NAMESPACE.polygon,
          idx,
          header,
          polygonPoints,
          FUSION_OCC_POLYGON_COLOR,
        ),
      );
    } else if (polygonPoints.length === 2) {
      markers.push(
        makeLineStrip(
          FUSION_OCC_NAMESPACE.polygon,
          idx,
          header,
          polygonPoints,
          FUSION_OCC_POLYGON_COLOR,
          0.3,
        ),
      );
    }

    // 速度箭头：从 center 出发，仅使用 x/y 分量；接近静止不绘制。
    if (center != undefined && velocity != undefined) {
      const speed2d = Math.hypot(velocity.x, velocity.y);
      if (speed2d >= FUSION_OCC_MIN_ARROW_SPEED) {
        const length = Math.min(
          speed2d * FUSION_OCC_ARROW_SPEED_SCALE,
          FUSION_OCC_ARROW_MAX_LENGTH,
        );
        const scaled = Math.max(length, FUSION_OCC_ARROW_MIN_LENGTH) / speed2d;
        markers.push(
          makeArrow(
            FUSION_OCC_NAMESPACE.velocity,
            idx,
            header,
            center,
            { x: center.x + velocity.x * scaled, y: center.y + velocity.y * scaled, z: center.z },
            FUSION_OCC_VELOCITY_COLOR,
          ),
        );
      }
    }

    // ID 标签：track_id → id → 数组下标；放在 center（缺失时回退 polygon 首点）上方。
    const trackId = obj.track_id;
    const labelIdValue = isFiniteNumber(trackId) ? trackId : isFiniteNumber(obj.id) ? obj.id : idx;
    const labelAnchor = center ?? polygonPoints[0];
    if (labelAnchor != undefined) {
      markers.push(
        makeText(
          FUSION_OCC_NAMESPACE.label,
          idx,
          header,
          labelAnchor.x,
          labelAnchor.y,
          labelAnchor.z,
          `#${labelIdValue}`,
          FUSION_OCC_LABEL_COLOR,
          12,
          true,
        ),
      );
    }
  });
}

const latestSensorFrameLayersByTopic = new Map<
  string,
  Map<SensorFrameSource, CachedSensorFrameLayer>
>();
const latestSensorFrameMarkerIdentitiesByTopic = new Map<
  string,
  Map<SensorFrameSource, Map<string, SensorFrameMarkerIdentity>>
>();
const latestRadarSlotsByTopic = new Map<string, RadarSlot[]>();

function detectSensorFrameSource(frameId: string): SensorFrameSource {
  const normalized = frameId.toLowerCase();
  if (/fuod|fond|foud/.test(normalized)) {
    return "fuod";
  }
  if (normalized.includes("lod")) {
    return "lod";
  }
  if (normalized.includes("radar")) {
    return "radar";
  }
  if (normalized.includes("lidar")) {
    return "lidar";
  }
  return "generic";
}

function getSensorFrameId(message: Obj, fallbackFrameId: string): string {
  const sensorId = message.sensor_id;
  if (typeof sensorId === "string" && sensorId.trim() !== "") {
    return sensorId;
  }

  const frame = (message.frame as Obj | undefined) ?? {};
  const sensorInfo = (frame.sensor_info as Obj | undefined) ?? {};
  const sensorFrameId = sensorInfo.frame_id;
  if (typeof sensorFrameId === "string" && sensorFrameId.trim() !== "") {
    return sensorFrameId;
  }
  return fallbackFrameId;
}

function updateSensorFrameLayerCache(
  topic: string,
  source: SensorFrameSource,
  frameId: string,
  stamp: unknown,
  receiveTimeNs: bigint,
  objects: Obj[],
  taxonomy: ObjectTaxonomyContext,
): bigint | undefined {
  const layersForTopic =
    latestSensorFrameLayersByTopic.get(topic) ??
    new Map<SensorFrameSource, CachedSensorFrameLayer>();
  const previousLayer = layersForTopic.get(source);
  // A backwards playback transition starts a new source epoch. Business
  // timestamps may legitimately differ or arrive out of order between sensor
  // sources and must never reset another layer's identity cache.
  const startsNewPlaybackEpoch =
    previousLayer == undefined || receiveTimeNs < previousLayer.receiveTimeNs;
  const objectsByKey = startsNewPlaybackEpoch
    ? new Map<string, CachedSensorFrameObject>()
    : previousLayer.objectsByKey;
  const objectKeyOccurrences = new Map<string, number>();
  for (const object of objects) {
    const baseObjectKey = sensorFrameObjectKey(object);
    const occurrence = objectKeyOccurrences.get(baseObjectKey) ?? 0;
    objectKeyOccurrences.set(baseObjectKey, occurrence + 1);
    objectsByKey.set(`${baseObjectKey}|${occurrence}`, {
      object,
      lastReceivedTimeNs: receiveTimeNs,
      taxonomy,
    });
  }
  if (source === "radar") {
    updateRadarSlots(topic, objects, startsNewPlaybackEpoch);
  }
  layersForTopic.set(source, { source, frameId, stamp, receiveTimeNs, objectsByKey });
  latestSensorFrameLayersByTopic.set(topic, layersForTopic);
  return receiveTimeNs;
}

function getActiveSensorFrameLayers(
  topic: string,
  nowNs: bigint | undefined,
): CachedSensorFrameLayer[] {
  const layersForTopic = latestSensorFrameLayersByTopic.get(topic);
  if (!layersForTopic) {
    return [];
  }
  const sourceOrder: Record<SensorFrameSource, number> = {
    lidar: 0,
    radar: 1,
    lod: 2,
    fuod: 3,
    generic: 4,
  };
  const layers = [...layersForTopic.values()].filter((layer) => {
    if (nowNs == undefined) {
      return true;
    }
    const layerAgeNs = nowNs - layer.receiveTimeNs;
    if (layerAgeNs < 0n) {
      return false;
    }
    for (const [key, cachedObject] of layer.objectsByKey) {
      const objectAgeNs = nowNs - cachedObject.lastReceivedTimeNs;
      if (objectAgeNs >= 0n && objectAgeNs > timePolicy.sensorFrame.objectTtl.durationNs) {
        layer.objectsByKey.delete(key);
      }
    }
    const layerTtl =
      layer.source === "radar"
        ? timePolicy.sensorFrame.radarLayerTtl.durationNs
        : timePolicy.sensorFrame.layerTtl.durationNs;
    return layerAgeNs <= layerTtl;
  });
  return layers.sort((a, b) => sourceOrder[a.source] - sourceOrder[b.source]);
}

function planarDistance(x: number, y: number): number {
  return Math.hypot(x, y);
}

export function isMatchedLeadObstacle(obstacle: Obj): boolean {
  return Number(obstacle.platoon_veh_order) === 0;
}

export function getMatchedLeadObstacleId(obstacles: readonly Obj[]): number | undefined {
  const matchedObstacle = obstacles.find(isMatchedLeadObstacle);
  const obstacleId = Number(matchedObstacle?.id);
  return Number.isFinite(obstacleId) ? obstacleId : undefined;
}

type LeadDisplayShape = {
  x: number;
  y: number;
  z: number;
  theta: number;
  length: number;
  width: number;
  height: number;
  color: Color;
};

type LeadDisplayGeometry = {
  tractor: LeadDisplayShape;
  trailer?: LeadDisplayShape;
};

export function buildLeadDisplayGeometry(
  x: number,
  y: number,
  z: number,
  theta: number,
  emLength: number,
  emWidth: number,
  emHeight: number,
  trailerAngle: number,
): LeadDisplayGeometry | undefined {
  if (
    ![x, y, z, theta, emLength, emWidth, emHeight, trailerAngle].every(Number.isFinite) ||
    emLength <= 0 ||
    emWidth <= 0 ||
    emHeight <= 0
  ) {
    return;
  }
  const leadShiftDistance =
    emLength / 2 - (LEAD_FRONT_EDGE_TO_CENTER_METERS + LEAD_REAR_AXLE_TO_CENTER_METERS);
  const rearAxleCenterX = x + leadShiftDistance * Math.cos(theta);
  const rearAxleCenterY = y + leadShiftDistance * Math.sin(theta);

  const tractorShiftDistance = LEAD_TRACTOR_LENGTH_METERS / 2 - LEAD_TRACTOR_REAR_TO_BACK_METERS;
  const tractorCenterX = rearAxleCenterX + tractorShiftDistance * Math.cos(theta);
  const tractorCenterY = rearAxleCenterY + tractorShiftDistance * Math.sin(theta);

  const groundZ = z - emHeight / 2;
  const tractorZ = groundZ + LEAD_TRACTOR_HEIGHT_METERS / 2;
  const geometry: LeadDisplayGeometry = {
    tractor: {
      x: tractorCenterX,
      y: tractorCenterY,
      z: tractorZ,
      theta,
      length: LEAD_TRACTOR_LENGTH_METERS,
      width: LEAD_TRACTOR_WIDTH_METERS,
      height: LEAD_TRACTOR_HEIGHT_METERS,
      color: LEAD_TRACTOR_COLOR,
    },
  };

  const trailerLength =
    emLength -
    (LEAD_FRONT_EDGE_TO_CENTER_METERS +
      LEAD_REAR_AXLE_TO_CENTER_METERS +
      LEAD_TRACTOR_REAR_AXLE_TO_HITCH_METERS);
  if (emLength > LEAD_TRACTOR_LENGTH_METERS && trailerLength > LEAD_TRAILER_MIN_LENGTH_METERS) {
    const trailerHeading = theta + trailerAngle;
    const hingeX = rearAxleCenterX - LEAD_TRACTOR_REAR_AXLE_TO_HITCH_METERS * Math.cos(theta);
    const hingeY = rearAxleCenterY - LEAD_TRACTOR_REAR_AXLE_TO_HITCH_METERS * Math.sin(theta);
    geometry.trailer = {
      x: hingeX - (trailerLength / 2) * Math.cos(trailerHeading),
      y: hingeY - (trailerLength / 2) * Math.sin(trailerHeading),
      z: groundZ + emHeight / 2,
      theta: trailerHeading,
      length: trailerLength,
      width: emWidth,
      height: emHeight,
      color: LEAD_TRAILER_COLOR,
    };
  }
  return geometry;
}

export function formatDistance(distance: number): string {
  return distance >= 100 ? `${distance.toFixed(0)}m` : `${distance.toFixed(1)}m`;
}

function formatSignedMetric(value: number): string {
  return value.toFixed(2);
}

function formatCompactPosition(x: number, y: number, z: number): string {
  return `${x.toFixed(1)},${y.toFixed(1)},${z.toFixed(1)}`;
}

function formatCompactSize(length: number, width: number, height: number): string {
  return `${length.toFixed(1)},${width.toFixed(1)},${height.toFixed(1)}`;
}

function formatLabelSize(length: number, width: number, height: number): string {
  return `${length.toFixed(1)}x${width.toFixed(1)}x${height.toFixed(1)}`;
}

function formatFootprintSize(length: number, width: number): string {
  return `${length.toFixed(1)}x${width.toFixed(1)}`;
}

function formatLaneIds(laneIds: unknown): string {
  const ids = Array.isArray(laneIds)
    ? laneIds.filter((id): id is number => typeof id === "number" && Number.isFinite(id))
    : [];
  return ids.length > 0 ? ids.join(",") : "-";
}

function averagePoint(points: readonly Vec3[]): Vec3 {
  if (points.length === 0) {
    return { x: 0, y: 0, z: 0 };
  }
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  for (const point of points) {
    sumX += point.x;
    sumY += point.y;
    sumZ += point.z;
  }
  return {
    x: sumX / points.length,
    y: sumY / points.length,
    z: sumZ / points.length,
  };
}

function computePlanarBounds(points: readonly Vec3[]): {
  center: Vec3;
  length: number;
  width: number;
} {
  if (points.length === 0) {
    return { center: { x: 0, y: 0, z: 0 }, length: 0, width: 0 };
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const point of points) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }

  return {
    center: {
      x: (minX + maxX) * 0.5,
      y: (minY + maxY) * 0.5,
      z: averagePoint(points).z,
    },
    length: maxX - minX,
    width: maxY - minY,
  };
}

function inferPolygonYaw(points: readonly Vec3[], vx: number, vy: number): number {
  if (Math.hypot(vx, vy) > 0.1) {
    return Math.atan2(vy, vx);
  }

  let bestYaw = 0;
  let maxDistanceSq = 0;
  for (let index = 0; index < points.length; index++) {
    const current = points[index]!;
    const next = points[(index + 1) % points.length]!;
    const dx = next.x - current.x;
    const dy = next.y - current.y;
    const distanceSq = dx * dx + dy * dy;
    if (distanceSq > maxDistanceSq) {
      maxDistanceSq = distanceSq;
      bestYaw = Math.atan2(dy, dx);
    }
  }
  return bestYaw;
}

function buildTriangleFan(points: readonly Vec3[]): Vec3[] {
  if (points.length < 3) {
    return [];
  }
  const triangles: Vec3[] = [];
  const anchor = points[0]!;
  for (let index = 1; index < points.length - 1; index++) {
    triangles.push(anchor, points[index]!, points[index + 1]!);
  }
  return triangles;
}

function sensorFrameNamespace(source: SensorFrameSource, layer: "box" | "edge" | "label"): string {
  return `${source}/${layer}`;
}

function sensorFrameObjectKey(obj: Obj): string {
  const collection = typeof obj._src === "string" ? obj._src.trim() : "";
  const input =
    typeof obj.sensor_input === "string" && obj.sensor_input.trim() !== ""
      ? obj.sensor_input.trim()
      : collection;
  const objectId = Number.isFinite(Number(obj.id)) ? String(obj.id) : "";
  const numericTrackId = Number(obj.track_id);
  const trackId =
    Number.isFinite(numericTrackId) && numericTrackId >= 0 ? String(obj.track_id) : "";
  const stableId = trackId !== "" ? `track:${trackId}` : `object:${objectId}`;
  return `${collection}|${input}|${stableId}`;
}

function radarObjectSourceKey(obj: Obj): string {
  const collection = typeof obj._src === "string" ? obj._src.trim() : "";
  const input =
    typeof obj.sensor_input === "string" && obj.sensor_input.trim() !== ""
      ? obj.sensor_input.trim()
      : collection || "radar";
  return input;
}

function radarObjectCenter(obj: Obj): { x: number; y: number; z: number } | undefined {
  const center = obj.center as Obj | undefined;
  if (!center) {
    return undefined;
  }
  const x = center.x;
  const y = center.y;
  const z = center.z;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof z !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z)
  ) {
    return undefined;
  }
  return { x, y, z };
}

function updateRadarSlots(topic: string, objects: Obj[], reset: boolean): void {
  const previousSlots = reset ? [] : (latestRadarSlotsByTopic.get(topic) ?? []);
  const slots: RadarSlot[] = previousSlots.map((slot) => ({ sourceKey: slot.sourceKey }));
  const candidates: Array<{
    slotIndex: number;
    objectIndex: number;
    distanceSq: number;
    identityMatch: boolean;
  }> = [];

  for (let slotIndex = 0; slotIndex < previousSlots.length; slotIndex++) {
    const previousObject = previousSlots[slotIndex]?.object;
    const previousCenter = previousObject ? radarObjectCenter(previousObject) : undefined;
    if (!previousObject || !previousCenter) {
      continue;
    }
    const previousSourceKey = radarObjectSourceKey(previousObject);
    for (let objectIndex = 0; objectIndex < objects.length; objectIndex++) {
      const object = objects[objectIndex]!;
      if (radarObjectSourceKey(object) !== previousSourceKey) {
        continue;
      }
      const center = radarObjectCenter(object);
      if (!center) {
        continue;
      }
      const dx = center.x - previousCenter.x;
      const dy = center.y - previousCenter.y;
      const dz = center.z - previousCenter.z;
      const distanceSq = dx * dx + dy * dy + dz * dz;
      if (distanceSq <= RADAR_SLOT_MATCH_DISTANCE_SQ) {
        candidates.push({
          slotIndex,
          objectIndex,
          distanceSq,
          identityMatch: sensorFrameObjectKey(previousObject) === sensorFrameObjectKey(object),
        });
      }
    }
  }

  candidates.sort(
    (a, b) => Number(b.identityMatch) - Number(a.identityMatch) || a.distanceSq - b.distanceSq,
  );
  const usedSlots = new Set<number>();
  const usedObjects = new Set<number>();
  for (const candidate of candidates) {
    if (usedSlots.has(candidate.slotIndex) || usedObjects.has(candidate.objectIndex)) {
      continue;
    }
    const object = objects[candidate.objectIndex]!;
    slots[candidate.slotIndex] = {
      object,
      sourceKey: radarObjectSourceKey(object),
    };
    usedSlots.add(candidate.slotIndex);
    usedObjects.add(candidate.objectIndex);
  }

  let freeSlotIndex = 0;
  for (let objectIndex = 0; objectIndex < objects.length; objectIndex++) {
    if (usedObjects.has(objectIndex)) {
      continue;
    }
    const object = objects[objectIndex]!;
    const sourceKey = radarObjectSourceKey(object);
    const preferredSlotIndex = slots.findIndex(
      (slot) => slot.object == undefined && slot.sourceKey === sourceKey,
    );
    const slot = { object, sourceKey };
    if (preferredSlotIndex >= 0) {
      slots[preferredSlotIndex] = slot;
    } else {
      while (freeSlotIndex < slots.length && slots[freeSlotIndex]?.object != undefined) {
        freeSlotIndex++;
      }
      if (freeSlotIndex < slots.length) {
        slots[freeSlotIndex] = slot;
        freeSlotIndex++;
      } else {
        slots.push(slot);
      }
    }
  }

  latestRadarSlotsByTopic.set(topic, slots);
}

function sensorFrameMarkerId(key: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index++) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash & 0x7fffffff;
}

function markerIdentityKey(marker: Obj): string | undefined {
  if (typeof marker.ns !== "string" || typeof marker.id !== "number") {
    return undefined;
  }
  return `${marker.ns}\u0000${marker.id}`;
}

function buildFootprintPoints(
  x: number,
  y: number,
  z: number,
  length: number,
  width: number,
  yaw: number,
): Vec3[] {
  const halfLength = length * 0.5;
  const halfWidth = width * 0.5;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const localPoints = [
    { x: halfLength, y: halfWidth },
    { x: halfLength, y: -halfWidth },
    { x: -halfLength, y: -halfWidth },
    { x: -halfLength, y: halfWidth },
  ];
  return localPoints.map((point) => ({
    x: x + point.x * cos - point.y * sin,
    y: y + point.x * sin + point.y * cos,
    z,
  }));
}

export function pushDreamviewLabel(
  markers: Obj[],
  header: Obj,
  startId: { v: number },
  x: number,
  y: number,
  z: number,
  height: number,
  title: string,
  detail: string,
  options: {
    color?: Color;
    namespace?: string;
    length?: number;
    width?: number;
  } = {},
): void {
  const length = options.length ?? 0;
  const width = options.width ?? 0;
  const isLargeObstacle =
    Math.max(length, width) >= LARGE_OBSTACLE_LABEL_MAX_DIMENSION ||
    length * width >= LARGE_OBSTACLE_LABEL_FOOTPRINT_AREA;
  markers.push(
    makeText(
      options.namespace ?? "label",
      startId.v++,
      header,
      x,
      y,
      isLargeObstacle ? z + height + 0.7 : z + height * 0.5,
      `${title}\n${detail}`,
      options.color ?? OBSTACLE_LABEL_COLOR,
      OBSTACLE_LABEL_FONT_SIZE,
      true,
      !isLargeObstacle,
    ),
  );
}

function pushFocusFootprint(
  markers: Obj[],
  header: Obj,
  id: number,
  x: number,
  y: number,
  z: number,
  length: number,
  width: number,
  yaw: number,
  color: Color,
  lineWidth = 0.12,
): void {
  markers.push(
    makeLineLoop(
      "focus",
      id,
      header,
      buildFootprintPoints(x, y, z + 0.05, length + 0.35, width + 0.35, yaw),
      color,
      lineWidth,
    ),
  );
}

function pushHeadingArrow(
  markers: Obj[],
  ns: string,
  id: number,
  header: Obj,
  x: number,
  y: number,
  z: number,
  height: number,
  boxLength: number,
  yaw: number,
  arrowLength: number,
  color: Color = HEADING_ARROW_COLOR,
): void {
  const frontOffset = boxLength * 0.5;
  const fx = x + Math.cos(yaw) * frontOffset;
  const fy = y + Math.sin(yaw) * frontOffset;
  const fz = z + height * 0.5;
  markers.push(
    makeArrow(
      ns,
      id,
      header,
      { x: fx, y: fy, z: fz },
      { x: fx + Math.cos(yaw) * arrowLength, y: fy + Math.sin(yaw) * arrowLength, z: fz },
      color,
      0.04,
      0.1,
      0.18,
    ),
  );
}

function pushVelocityArrowFromFront(
  markers: Obj[],
  ns: string,
  id: number,
  header: Obj,
  x: number,
  y: number,
  z: number,
  height: number,
  boxLength: number,
  yaw: number,
  vx: number,
  vy: number,
  speed: number,
  shaftDiameter = OBSTACLE_VELOCITY_ARROW_SHAFT_DIAMETER,
  headDiameter = OBSTACLE_VELOCITY_ARROW_HEAD_DIAMETER,
  headLength = OBSTACLE_VELOCITY_ARROW_HEAD_LENGTH,
): void {
  const len = getVelocityArrowLength(speed);
  const velTheta = Math.atan2(vy, vx);
  const frontOff = boxLength * 0.5;
  const fx = x + Math.cos(yaw) * frontOff;
  const fy = y + Math.sin(yaw) * frontOff;
  const fz = z + height * 0.7;
  markers.push(
    makeArrow(
      ns,
      id,
      header,
      { x: fx, y: fy, z: fz },
      { x: fx + len * Math.cos(velTheta), y: fy + len * Math.sin(velTheta), z: fz },
      speedToVelocityArrowColor(speed),
      shaftDiameter,
      headDiameter,
      headLength,
    ),
  );
}

function pushSensorFrameTextLabel(
  markers: Obj[],
  ns: string,
  id: number,
  header: Obj,
  x: number,
  y: number,
  z: number,
  height: number,
  text: string,
  color: Color,
): void {
  markers.push(
    makeText(
      ns,
      id,
      header,
      x,
      y,
      z + height + 0.55,
      text,
      color,
      SENSOR_FRAME_LABEL_FONT_SIZE,
      true,
    ),
  );
}

function renderLidarSensorFrameObject(
  markers: Obj[],
  header: Obj,
  baseId: number,
  obj: Obj,
  taxonomy: ObjectTaxonomyContext,
): void {
  const center = (obj.center as Obj | undefined) ?? {};
  const size = (obj.size as Obj | undefined) ?? {};
  const velocity = (obj.velocity as Obj | undefined) ?? {};
  const x = (center.x as number) ?? 0;
  const y = (center.y as number) ?? 0;
  const z = (center.z as number) ?? 0;
  const vx = (velocity.x as number) ?? 0;
  const vy = (velocity.y as number) ?? 0;
  const theta = (obj.theta as number) ?? 0;
  const height = (size.z as number) ?? 1;
  const length = (size.x as number) ?? 1;
  const width = (size.y as number) ?? 1;
  const objId = (obj.id as number) ?? baseId;
  const trackId = (obj.track_id as number) ?? objId;
  const objType = readEnumValue(obj.type, "type");
  const subType = readEnumValue(obj.sub_type, "sub_type");
  const color = colorForTaxonomyObstacle(objType, subType, taxonomy);

  markers.push(
    makeCube(
      sensorFrameNamespace("lidar", "box"),
      baseId,
      header,
      x,
      y,
      z,
      length,
      width,
      height,
      theta,
      withAlpha(color, SENSOR_FRAME_LIDAR_FILL_ALPHA),
    ),
  );
  markers.push(
    makeBoxEdges(
      sensorFrameNamespace("lidar", "edge"),
      baseId,
      header,
      x,
      y,
      z,
      length,
      width,
      height,
      theta,
      withAlpha(color, SENSOR_FRAME_LIDAR_EDGE_ALPHA),
      0.08,
    ),
  );
  pushSensorFrameTextLabel(
    markers,
    sensorFrameNamespace("lidar", "label"),
    baseId,
    header,
    x,
    y,
    z,
    height,
    `track:${trackId} type:${getObjectTypeName(objType, taxonomy)}\npos:${formatCompactPosition(x, y, z)} vx:${formatSignedMetric(vx)} vy:${formatSignedMetric(vy)}\nyaw:${theta.toFixed(2)} size:${formatCompactSize(length, width, height)}`,
    SENSOR_FRAME_LIDAR_LABEL_COLOR,
  );
}

function renderRadarSensorFrameLayer(
  markers: Obj[],
  header: Obj,
  slots: readonly RadarSlot[],
): void {
  const activeObjects = slots.flatMap((slot) => (slot.object ? [slot.object] : []));
  const activePoints = activeObjects.map((obj) => {
    const center = radarObjectCenter(obj);
    return center ?? { x: 0, y: 0, z: 0 };
  });
  const sphereColor =
    activePoints.length > 0 ? SENSOR_FRAME_RADAR_COLOR : withAlpha(SENSOR_FRAME_RADAR_COLOR, 0);
  markers.push(
    makeSphereList(
      sensorFrameNamespace("radar", "box"),
      0,
      header,
      activePoints.length > 0 ? activePoints : [{ x: 0, y: 0, z: 0 }],
      sphereColor,
      SENSOR_FRAME_RADAR_SPHERE_DIAMETER,
    ),
  );

  slots.forEach((slot, slotId) => {
    const obj = slot.object;
    const center = obj ? radarObjectCenter(obj) : undefined;
    const velocity = (obj?.velocity as Obj | undefined) ?? {};
    const x = center?.x ?? 0;
    const y = center?.y ?? 0;
    const z = center?.z ?? 0;
    const vx = (velocity.x as number) ?? 0;
    const vy = (velocity.y as number) ?? 0;
    const vz = (velocity.z as number) ?? 0;
    const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
    const len = obj
      ? Math.min(
          SENSOR_FRAME_RADAR_ARROW_MAX_LENGTH,
          Math.max(SENSOR_FRAME_RADAR_ARROW_MIN_LENGTH, speed * SENSOR_FRAME_RADAR_ARROW_SCALE),
        )
      : 1e-6;
    const velTheta = obj ? Math.atan2(vy, vx) : 0;
    const arrowColor = obj
      ? speedToVelocityArrowColor(speed)
      : withAlpha(SENSOR_FRAME_RADAR_COLOR, 0);
    markers.push(
      makeArrow(
        sensorFrameNamespace("radar", "edge"),
        slotId,
        header,
        { x, y, z },
        { x: x + len * Math.cos(velTheta), y: y + len * Math.sin(velTheta), z },
        arrowColor,
        SENSOR_FRAME_RADAR_ARROW_SHAFT_DIAMETER,
        SENSOR_FRAME_RADAR_ARROW_HEAD_DIAMETER,
        SENSOR_FRAME_RADAR_ARROW_HEAD_LENGTH,
      ),
    );

    const objId = obj ? ((obj.id as number) ?? slotId) : slotId;
    pushSensorFrameTextLabel(
      markers,
      sensorFrameNamespace("radar", "label"),
      slotId,
      header,
      x,
      y,
      z,
      0.2,
      obj ? `id:${objId}\nvx:${formatSignedMetric(vx)} vy:${formatSignedMetric(vy)}` : "",
      obj ? SENSOR_FRAME_RADAR_LABEL_COLOR : withAlpha(SENSOR_FRAME_RADAR_LABEL_COLOR, 0),
    );
  });
}

function renderGenericSensorFrameObject(
  markers: Obj[],
  header: Obj,
  baseId: number,
  objectKey: string,
  obj: Obj,
  source: SensorFrameSource,
  taxonomy: ObjectTaxonomyContext,
): void {
  const center = (obj.center as Obj | undefined) ?? {};
  const size = (obj.size as Obj | undefined) ?? {};
  const velocity = (obj.velocity as Obj | undefined) ?? {};
  const x = (center.x as number) ?? 0;
  const y = (center.y as number) ?? 0;
  const z = (center.z as number) ?? 0;
  const vx = (velocity.x as number) ?? 0;
  const vy = (velocity.y as number) ?? 0;
  const vz = (velocity.z as number) ?? 0;
  const theta = (obj.theta as number) ?? 0;
  const height = (size.z as number) ?? 1;
  const length = (size.x as number) ?? 1;
  const width = (size.y as number) ?? 1;
  const objId = (obj.id as number) ?? baseId;
  const trackId = (obj.track_id as number) ?? objId;
  const confidence = (obj.confidence as number) ?? 0;
  const objType = readEnumValue(obj.type, "type");
  const subType = readEnumValue(obj.sub_type, "sub_type");
  const polygon = (obj.polygon as Obj[] | undefined) ?? [];
  const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
  const distance = planarDistance(x, y);
  const color =
    source === "lod"
      ? NN_COLORS.LOD
      : source === "fuod"
        ? NN_COLORS.FUOD
        : colorForTaxonomyObstacle(objType, subType, taxonomy);

  markers.push(
    makeCube(
      sensorFrameNamespace(source, "box"),
      baseId,
      header,
      x,
      y,
      z,
      length,
      width,
      height,
      theta,
      withAlpha(color, FILL_ALPHA),
    ),
  );
  markers.push(
    makeBoxEdges(
      sensorFrameNamespace(source, "edge"),
      baseId,
      header,
      x,
      y,
      z,
      length,
      width,
      height,
      theta,
      withAlpha(color, EDGE_ALPHA),
    ),
  );
  pushHeadingArrow(
    markers,
    sensorFrameNamespace(source, "edge"),
    sensorFrameMarkerId(`${objectKey}|heading`),
    header,
    x,
    y,
    z,
    height,
    length,
    theta,
    Math.max(1.2, length * 0.35),
  );

  if (speed > 0.1) {
    pushVelocityArrowFromFront(
      markers,
      sensorFrameNamespace(source, "edge"),
      sensorFrameMarkerId(`${objectKey}|velocity`),
      header,
      x,
      y,
      z,
      height,
      length,
      theta,
      vx,
      vy,
      speed,
    );
  }

  if (polygon.length > 2) {
    const polyPts = polygon.map((p) => ({
      x: (p.x as number) ?? 0,
      y: (p.y as number) ?? 0,
      z: (p.z as number) ?? 0,
    }));
    markers.push(
      makeLineLoop(
        sensorFrameNamespace(source, "edge"),
        sensorFrameMarkerId(`${objectKey}|polygon`),
        header,
        polyPts,
        {
          r: 1,
          g: 1,
          b: 1,
          a: 1,
        },
      ),
    );
  }

  pushDreamviewLabel(
    markers,
    header,
    { v: baseId },
    x,
    y,
    z,
    height,
    `#${trackId}`,
    `${formatDistance(distance)} ${speed.toFixed(1)}m/s ${getObjectTypeName(objType, taxonomy)}\nconf ${Math.round(confidence * 100)}%`,
    {
      color: OBSTACLE_LABEL_COLOR,
      namespace: sensorFrameNamespace(source, "label"),
      length,
      width,
    },
  );
}

export function sortTrajectoriesByProbability(trajectories: Obj[]): Obj[] {
  return [...trajectories].sort(
    (a, b) => ((b.probability as number) ?? 0) - ((a.probability as number) ?? 0),
  );
}

export function buildPredictionTrajectoryMarker(
  id: number,
  header: Obj,
  trajectoryPoints: Obj[] | undefined,
  fallbackSpeed: number,
  style = {
    width: DEFAULT_PREDICTION_TRAJECTORY_WIDTH,
    alpha: DEFAULT_PREDICTION_TRAJECTORY_ALPHA,
  },
): Obj | undefined {
  const pointsWithSpeed =
    trajectoryPoints?.map((tp) => {
      const pathPoint = (tp.path_point as Obj | undefined) ?? {};
      return {
        point: {
          x: (pathPoint.x as number) ?? 0,
          y: (pathPoint.y as number) ?? 0,
          z: ((pathPoint.z as number) ?? 0) + 1,
        },
        speed: (tp.v as number) ?? fallbackSpeed,
      };
    }) ?? [];

  if (pointsWithSpeed.length <= 1) {
    return undefined;
  }

  const speeds = pointsWithSpeed.map((item) => item.speed);
  const marker = makeWideLineStrip(
    "prediction_trajectory",
    id,
    header,
    pointsWithSpeed.map((item) => item.point),
    withAlpha(PLANNING_PATH_STYLE_COLOR, style.alpha),
    style.width,
  );
  marker.colors = speeds.map((pointSpeed) =>
    withAlpha(speedToTrajectoryColor(pointSpeed), style.alpha),
  );
  return marker;
}

// 将 CubicCurve 采样为离散点序列（车体系：x=s 纵向, y=c0+c1*s+c2*s^2+c3*s^3 横向）
function sampleCubicCurve(curve: Obj, numSamples = 20): Vec3[] {
  const c0 = (curve.c0 as number) ?? 0;
  const c1 = (curve.c1 as number) ?? 0;
  const c2 = (curve.c2 as number) ?? 0;
  const c3 = (curve.c3 as number) ?? 0;
  const start = (curve.start as number) ?? 0;
  const end = (curve.end as number) ?? 0;

  if (end <= start || numSamples < 2) {
    return [];
  }

  const points: Vec3[] = [];
  const step = (end - start) / (numSamples - 1);
  for (let i = 0; i < numSamples; i++) {
    const s = start + i * step;
    const d = c0 + c1 * s + c2 * s * s + c3 * s * s * s;
    points.push({ x: s, y: d, z: 0 });
  }
  return points;
}

// ── perception_nn_msgs.msg.Objects ─────────────────────────────────────────
// 已确认发布 topic：/perception/nn/fuod、/perception/nn/fu25d、/perception/nn/lod。
// converter 按 schema 覆盖任意 topic；来源颜色额外识别 /fuod|fond|foud/i、/lod/i、/fu25d/i。
// 这些 topic 的 Objects.type 在 v2 版本区间中按新版 EM ObjectSubType 解释。
// objects[]: { box3d: { center:[x,y,z], dimensions:[x,y,z], yaw, id, score }, type, score }
// center / dimensions 是 repeated float 数组

export const nnObjectsConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "perception_nn_msgs.msg.Objects",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const taxonomy = resolveMessageTaxonomy(m);
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const objects = filterNnObjects((m.objects as Obj[] | undefined) ?? [], event, "objects");

    const isFuod = /fuod|fond|foud/i.test(event.topic);
    const isLod = /lod/i.test(event.topic);
    const isFu25d = /fu25d/i.test(event.topic);
    const nnFill: Color = isFuod
      ? NN_COLORS.FUOD
      : isLod
        ? NN_COLORS.LOD
        : isFu25d
          ? NN_COLORS.FU25D
          : NN_FILL_COLOR;
    const nnEdge: Color = nnFill;
    const tagPrefix = isFuod ? "[FUOD]" : isLod ? "[LOD]" : isFu25d ? "[FU25D]" : "";

    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
    const labelId = { v: 1 };

    objects.forEach((obj, idx) => {
      const box = obj.box3d as Obj | undefined;
      const centerArr = (box?.center as number[] | undefined) ?? [0, 0, 0];
      const dimArr = (box?.dimensions as number[] | undefined) ?? [1, 1, 1];
      const yaw = (box?.yaw as number) ?? 0;
      const boxId = (box?.id as number) ?? idx;
      const objType = readEnumValue(obj.type, "type");
      const score = (box?.score as number | undefined) ?? (obj.score as number | undefined) ?? 0;

      const x = centerArr[0] ?? 0;
      const y = centerArr[1] ?? 0;
      const z = centerArr[2] ?? 0;
      const l = dimArr[0] ?? 1;
      const w = dimArr[1] ?? 1;
      const height = dimArr[2] ?? 1;
      const distance = planarDistance(x, y);

      markers.push(
        makeCube("box", idx, h, x, y, z, l, w, height, yaw, withAlpha(nnFill, NN_BOX_FILL_ALPHA)),
      );
      markers.push(
        makeBoxEdges("edge", idx, h, x, y, z, l, w, height, yaw, withAlpha(nnEdge, 1), 0.05),
      );
      pushHeadingArrow(
        markers,
        "heading",
        idx,
        h,
        x,
        y,
        z,
        height,
        l,
        yaw,
        Math.max(1.2, l * 0.35),
      );
      pushDreamviewLabel(
        markers,
        h,
        labelId,
        x,
        y,
        z,
        height,
        `${tagPrefix}#${boxId}`,
        `${formatDistance(distance)} ${Math.round(score * 100)}% ${getNnObjectTypeName(objType, taxonomy)}`,
        { length: l, width: w },
      );
    });

    return { markers };
  },
};

// ── perception_nn_msgs.msg.Boxes3D ─────────────────────────────────────────
// converter 按 schema 覆盖任意 topic；来源颜色识别 /fuod|fond|foud/i、/lod/i、/fu25d/i。
// 常见命名与 NN Objects 相同：/perception/nn/fuod、/perception/nn/fu25d、/perception/nn/lod。
// 该 schema 没有 type/sub_type，本次不改动。
// boxes[]: { center:[x,y,z], dimensions:[x,y,z], yaw, id, score }

export const nnBoxes3dConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "perception_nn_msgs.msg.Boxes3D",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const boxes = filterNnObjects((m.boxes as Obj[] | undefined) ?? [], event, "boxes");

    const isFuod = /fuod|fond|foud/i.test(event.topic);
    const isLod = /lod/i.test(event.topic);
    const isFu25d = /fu25d/i.test(event.topic);
    const nnFill: Color = isFuod
      ? NN_COLORS.FUOD
      : isLod
        ? NN_COLORS.LOD
        : isFu25d
          ? NN_COLORS.FU25D
          : NN_FILL_COLOR;
    const nnEdge: Color = nnFill;
    const tagPrefix = isFuod ? "[FUOD]" : isLod ? "[LOD]" : isFu25d ? "[FU25D]" : "";

    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
    const labelId = { v: 1 };

    boxes.forEach((box, idx) => {
      const centerArr = (box.center as number[] | undefined) ?? [0, 0, 0];
      const dimArr = (box.dimensions as number[] | undefined) ?? [1, 1, 1];
      const yaw = (box.yaw as number) ?? 0;
      const boxId = (box.id as number) ?? idx;
      const score = (box.score as number) ?? 0;
      // Keep both the object-level fields and the box3d namespace available so
      // the topic filter can use either `score` or `box3d.score`.

      const x = centerArr[0] ?? 0;
      const y = centerArr[1] ?? 0;
      const z = centerArr[2] ?? 0;
      const l = dimArr[0] ?? 1;
      const w = dimArr[1] ?? 1;
      const height = dimArr[2] ?? 1;
      const distance = planarDistance(x, y);

      markers.push(
        makeCube("box", idx, h, x, y, z, l, w, height, yaw, withAlpha(nnFill, NN_BOX_FILL_ALPHA)),
      );
      markers.push(
        makeBoxEdges("edge", idx, h, x, y, z, l, w, height, yaw, withAlpha(nnEdge, 1), 0.05),
      );
      pushHeadingArrow(
        markers,
        "heading",
        idx,
        h,
        x,
        y,
        z,
        height,
        l,
        yaw,
        Math.max(1.2, l * 0.35),
      );
      pushDreamviewLabel(
        markers,
        h,
        labelId,
        x,
        y,
        z,
        height,
        `${tagPrefix}#${boxId}`,
        `${formatDistance(distance)} ${Math.round(score * 100)}%`,
        { length: l, width: w },
      );
    });

    return { markers };
  },
};

// ── perception_em_msgs.msg.EmObstacles ────────────────────────────────────
// 已确认发布 topic：/perception/em/obstacles、/perception/em/safety_related_obstacles。
// converter 按 schema 覆盖任意 EmObstacles topic；名称含 safety_related 的 topic 使用安全色。
// type/sub_type 根据顶层 common_header.version 的 taxonomy 区间解释。
// em_obstacle[]: { position, velocity, acceleration, length, width, height, theta, sub_type, id, ... }

export type EmObstacleMarkerBuildOptions = {
  filterPlatoonLead?: boolean;
  topicConfig?: unknown;
};

export function buildEmObstacleMarkers(
  msg: unknown,
  event: MessageEvent,
  { filterPlatoonLead = false, topicConfig = event.topicConfig }: EmObstacleMarkerBuildOptions = {},
): Obj[] {
  const m = msg as Obj;
  const taxonomy = resolveMessageTaxonomy(m);
  const header = m.header as Obj | undefined;
  const frameId = normalizeVehicleFrameId(header);
  const stamp = getEffectiveEventTime(event);
  const h = makeHeader(frameId, stamp);
  const obstacles = (m.em_obstacle as Obj[] | undefined) ?? [];
  const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
  const labelId = { v: 1 };

  obstacles.forEach((obs, idx) => {
    const pos = (obs.position as Obj | undefined) ?? {};
    const x = (pos.x as number) ?? 0;
    const y = (pos.y as number) ?? 0;
    const z = (pos.z as number) ?? 0;
    const height = (obs.height as number) ?? 1;
    if (!shouldShowDebugObstacle({ topicConfig }, obs.is_debug_obstacle)) {
      return;
    }
    const vel = (obs.velocity as Obj | undefined) ?? {};
    const accel = (obs.acceleration as Obj | undefined) ?? {};
    const theta = (obs.theta as number) ?? 0;
    const decodedObsId = Number(obs.id);
    const obsId = Number.isFinite(decodedObsId) ? decodedObsId : idx;
    const subType = extractEnumValue(obs.sub_type, "sub_type");
    const messageSource = extractEnumValue(obs.message_source, "message_source");
    const polygonPoints = (obs.polygon_point as Obj[] | undefined) ?? [];
    const measurements = (obs.measurements as Obj[] | undefined) ?? [];
    const trajectory = (obs.trajectory as Obj | undefined) ?? {};

    const vx = (vel.x as number) ?? 0;
    const vy = (vel.y as number) ?? 0;
    const vz = (vel.z as number) ?? 0;
    const ax = (accel.x as number) ?? 0;
    const ay = (accel.y as number) ?? 0;
    const az = (accel.z as number) ?? 0;
    const length = (obs.length as number) ?? 1;
    const width = (obs.width as number) ?? 1;
    const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
    const objType = extractEnumValue(obs.type, "type");
    const color = colorForTaxonomyObstacle(objType, subType, taxonomy);
    const isSafety = event.topic.includes("safety_related");
    // EM explicitly marks the duplicate platoon lead with platoon_veh_order=0.
    // Filter it only while this panel is displaying predictionleadervehicle.
    if (filterPlatoonLead && isMatchedLeadObstacle(obs)) {
      return;
    }
    const distance = planarDistance(x, y);
    const obsColor = isSafety ? ({ r: 1, g: 0.27, b: 0.1, a: 1 } as Color) : color;
    const idText = isSafety ? `⚠${obsId}` : `#${obsId}`;
    const sourceText = getEmObstacleMessageSourceName(messageSource);

    markers.push(
      makeCube(
        "box",
        idx,
        h,
        x,
        y,
        z,
        length,
        width,
        height,
        theta,
        withAlpha(obsColor, EM_BOX_FILL_ALPHA),
      ),
    );
    markers.push(
      makeBoxEdges(
        "edge",
        idx,
        h,
        x,
        y,
        z,
        length,
        width,
        height,
        theta,
        withAlpha(obsColor, EDGE_ALPHA),
      ),
    );
    pushHeadingArrow(
      markers,
      "heading",
      idx,
      h,
      x,
      y,
      z,
      height,
      length,
      theta,
      Math.max(1.4, length * 0.4),
    );
    // 速度矢量箭头（蓝→红速度渐变）— 从车头前方出发
    if (speed > 0.1) {
      pushVelocityArrowFromFront(
        markers,
        "velocity",
        idx,
        h,
        x,
        y,
        z,
        height,
        length,
        theta,
        vx,
        vy,
        speed,
      );
    }

    // 加速度矢量箭头（橙）— 从车头前方出发
    const accelMag = Math.sqrt(ax * ax + ay * ay + az * az);
    if (accelMag > 0.05) {
      const len = Math.min(accelMag * 0.5, 2);
      const accelTheta = Math.atan2(ay, ax);
      const frontOff = length * 0.5;
      const fx = x + Math.cos(theta) * frontOff;
      const fy = y + Math.sin(theta) * frontOff;
      const fz = z + height * 0.3;
      markers.push(
        makeArrow(
          "accel",
          idx,
          h,
          { x: fx, y: fy, z: fz },
          { x: fx + len * Math.cos(accelTheta), y: fy + len * Math.sin(accelTheta), z: fz },
          { r: 1, g: 0.5, b: 0, a: 1 },
          0.08,
          0.18,
          0.22,
        ),
      );
    }

    // 多边形轮廓（闭合）
    if (polygonPoints.length > 2) {
      const polyPts = polygonPoints.map((p) => ({
        x: (p.x as number) ?? 0,
        y: (p.y as number) ?? 0,
        z: (p.z as number) ?? 0,
      }));
      markers.push(makeLineLoop("polygon", idx, h, polyPts, { r: 1, g: 0.5, b: 0, a: 1 }));
    }

    // 历史轨迹（蓝）
    const rawTrajPoints: unknown = trajectory.trajectory_points;
    const trajPoints: Obj[] = Array.isArray(rawTrajPoints)
      ? (rawTrajPoints as Obj[])
      : rawTrajPoints != undefined
        ? [rawTrajPoints as Obj]
        : [];
    if (trajPoints.length > 1) {
      const trajPts = trajPoints.map((p) => ({
        x: (p.x as number) ?? 0,
        y: (p.y as number) ?? 0,
        z: (p.z as number) ?? 0,
      }));
      markers.push(
        makeWideLineStrip("trajectory", idx, h, trajPts, { r: 0.5, g: 0.5, b: 1, a: 1 }, 0.06),
      );
    }

    // 拟合曲线轨迹（黄）
    const trajectoryCurve = trajectory.trajectory_curve as Obj | undefined;
    if (trajectoryCurve) {
      const curvePoints = sampleCubicCurve(trajectoryCurve);
      if (curvePoints.length > 1) {
        markers.push(
          makeWideLineStrip("traj_curve", idx, h, curvePoints, { r: 1, g: 0.8, b: 0, a: 1 }, 0.04),
        );
      }
    }

    // 传感器测量点（SPHERE_LIST）
    if (measurements.length > 0) {
      const measPts = measurements.map((meas) => {
        const measPos = (meas.position as Obj | undefined) ?? {};
        return {
          x: (measPos.x as number) ?? 0,
          y: (measPos.y as number) ?? 0,
          z: (measPos.z as number) ?? 0,
        };
      });
      markers.push(
        makeSphereList("measurement", idx, h, measPts, { r: 0, g: 1, b: 0.5, a: 1 }, 0.12),
      );
    }

    pushDreamviewLabel(
      markers,
      h,
      labelId,
      x,
      y,
      z,
      height,
      `${idText} ${sourceText}`,
      `${formatDistance(distance)} ${speed.toFixed(1)}m/s ${getObjectSubTypeName(subType, taxonomy)}\n${theta.toFixed(2)} ${formatLabelSize(length, width, height)}`,
      { length, width },
    );
  });

  return markers;
}

export const emObstaclesConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "perception_em_msgs.msg.EmObstacles",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const obstacles = (m.em_obstacle as Obj[] | undefined) ?? [];
    updatePerceptionObstacleCache(obstacles, frameId, stamp);
    return { markers: buildEmObstacleMarkers(m, event) };
  },
};

// ── perception_em_msgs.msg.OccObstacles ───────────────────────────────────
// 已确认发布 topic：/perception/em/occ_polygons、/perception/em/occ_polygons_target。
// converter 按 schema 覆盖任意 OccObstacles topic；名称含 occ_polygons_target 的 topic 使用目标红色。
// 此消息明确不纳入本次 taxonomy 版本化改动。
// occ_obstacles[]: { occ_points[], velocity, acceleration, type, sub_type, id, ... }

export const occObstaclesConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "perception_em_msgs.msg.OccObstacles",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = (m.header as Obj | undefined) ?? (m.common_header as Obj | undefined);
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const obstacles = (m.occ_obstacles as Obj[] | undefined) ?? [];

    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
    const labelId = { v: 1 };

    obstacles.forEach((obs, idx) => {
      const occPointsRaw = (obs.occ_points as Obj[] | undefined) ?? [];
      const velocity = (obs.velocity as Obj | undefined) ?? {};
      const acceleration = (obs.acceleration as Obj | undefined) ?? {};
      const obsId = (obs.id as number) ?? idx;
      const objType = extractEnumValue(obs.type, "type");
      const subType = extractEnumValue(obs.sub_type, "sub_type");
      const trackingTime = (obs.tracking_time as number) ?? 0;
      const laneIds = obs.lane_ids;
      const vx = (velocity.x as number) ?? 0;
      const vy = (velocity.y as number) ?? 0;
      const ax = (acceleration.x as number) ?? 0;
      const ay = (acceleration.y as number) ?? 0;
      const speed = Math.hypot(vx, vy);
      const accelMag = Math.hypot(ax, ay);
      const polygon = occPointsRaw.map((point) => ({
        x: (point.x as number) ?? 0,
        y: (point.y as number) ?? 0,
        z: 0.05,
      }));
      const hasPolygon = polygon.length >= 2;
      const bounds = computePlanarBounds(polygon);
      const center = hasPolygon ? bounds.center : { x: 0, y: 0, z: 0.05 };
      const yaw = inferPolygonYaw(polygon, vx, vy);
      const distance = planarDistance(center.x, center.y);
      const color = colorForObstacle(objType, subType);
      const polygonColor = event.topic.includes("occ_polygons_target")
        ? OCC_TARGET_POLYGON_COLOR
        : OCC_POLYGON_COLOR;
      const footprintLength = Math.max(bounds.length, 0.8);
      const footprintWidth = Math.max(bounds.width, 0.6);
      const labelHeight = 0.25;

      if (polygon.length >= 3) {
        markers.push(
          makeTriangleList(
            "polygon_fill",
            idx,
            h,
            buildTriangleFan(polygon),
            withAlpha(polygonColor, OCC_FILL_ALPHA),
          ),
        );
        markers.push(
          makeLineLoop("polygon", idx, h, polygon, withAlpha(polygonColor, EDGE_ALPHA), 0.3),
        );
      } else if (polygon.length === 2) {
        markers.push(
          makeLineStrip("polygon", idx, h, polygon, withAlpha(polygonColor, EDGE_ALPHA), 0.3),
        );
      }

      if (hasPolygon) {
        pushHeadingArrow(
          markers,
          "heading",
          idx,
          h,
          center.x,
          center.y,
          0.05,
          labelHeight,
          footprintLength,
          yaw,
          Math.max(1.0, footprintLength * 0.45),
          withAlpha(color, 0.95),
        );
      }

      if (speed > 0.1) {
        pushVelocityArrowFromFront(
          markers,
          "velocity",
          idx,
          h,
          center.x,
          center.y,
          0.05,
          labelHeight,
          footprintLength,
          yaw,
          vx,
          vy,
          speed,
          0.12,
          0.24,
          0.2,
        );
      }

      if (accelMag > 0.05) {
        const len = Math.min(accelMag * 0.5, 1.5);
        const accelTheta = Math.atan2(ay, ax);
        const frontOff = footprintLength * 0.5;
        const fx = center.x + Math.cos(yaw) * frontOff;
        const fy = center.y + Math.sin(yaw) * frontOff;
        const fz = 0.12;
        markers.push(
          makeArrow(
            "accel",
            idx,
            h,
            { x: fx, y: fy, z: fz },
            { x: fx + len * Math.cos(accelTheta), y: fy + len * Math.sin(accelTheta), z: fz },
            { r: 1, g: 0.5, b: 0, a: 1 },
            0.06,
            0.14,
            0.18,
          ),
        );
      }

      pushDreamviewLabel(
        markers,
        h,
        labelId,
        center.x,
        center.y,
        0.05,
        labelHeight,
        `#${obsId} OCC`,
        `${formatDistance(distance)} ${speed.toFixed(1)}m/s ${getObstacleSubTypeName(subType)}\n${trackingTime.toFixed(2)}s ${formatFootprintSize(footprintLength, footprintWidth)} ${formatLaneIds(laneIds)}`,
        { length: footprintLength, width: footprintWidth },
      );
    });

    return { markers };
  },
};

// ── canbus_sensor_msgs.msg.Objects ────────────────────────────────────────
// converter 按 schema 覆盖任意 canbus_sensor_msgs.msg.Objects topic；当前仓库和已提供录包
// 没有可确认的固定发布 topic，新增约定时请在此补充。
// obj_list[]: { x, y, z, vx, vy, length, width, height, track_id, type }

export const canbusObjectsConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "canbus_sensor_msgs.msg.Objects",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const objects = (m.obj_list as Obj[] | undefined) ?? [];

    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
    const labelId = { v: 1 };

    objects.forEach((obj, idx) => {
      const x = (obj.x as number) ?? 0;
      const y = (obj.y as number) ?? 0;
      const z = (obj.z as number) ?? 0;
      const vx = (obj.vx as number) ?? 0;
      const vy = (obj.vy as number) ?? 0;
      const length = (obj.length as number) ?? 1;
      const width = (obj.width as number) ?? 1;
      const height = (obj.height as number) ?? 1;
      const trackId = (obj.track_id as number) ?? idx;
      const objType = (obj.type as number) ?? 0;
      const speed = Math.sqrt(vx * vx + vy * vy);
      const distance = planarDistance(x, y);
      const color = colorForType(objType);

      markers.push(
        makeCube("box", idx, h, x, y, z, length, width, height, 0, withAlpha(color, FILL_ALPHA)),
      );
      markers.push(
        makeBoxEdges(
          "edge",
          idx,
          h,
          x,
          y,
          z,
          length,
          width,
          height,
          0,
          withAlpha(color, EDGE_ALPHA),
        ),
      );
      pushDreamviewLabel(
        markers,
        h,
        labelId,
        x,
        y,
        z,
        height,
        `T#${trackId}`,
        `${formatDistance(distance)} ${speed.toFixed(1)}m/s ${getObstacleTypeName(objType)}`,
        { length, width },
      );
    });

    return { markers };
  },
};

// ── perception_em_msgs.msg.OccPolygons ─────────────────────────────────────
// 已确认发布 topic：/perception/em/inner/occ_polygons、/perception/nn/vocc_polygons。
// converter 按 schema 覆盖任意 OccPolygons topic。
// 该 schema 仅含点集，没有 type/sub_type，本次不改动。
// occ_polygons[]: { points: Point2D[] }
// The proto contains multiple polygons in one message, so this is a MarkerArray
// converter rather than a geometry_msgs/PolygonStamped topic registration.
export const occPolygonsConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "perception_em_msgs.msg.OccPolygons",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = (m.header as Obj | undefined) ?? (m.common_header as Obj | undefined);
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const polygons = (m.occ_polygons as Obj[] | undefined) ?? [];
    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];

    polygons.forEach((polygon, index) => {
      const points = ((polygon.points as Obj[] | undefined) ?? []).map((point) => ({
        x: (point.x as number) ?? 0,
        y: (point.y as number) ?? 0,
        z: 0.05,
      }));

      if (points.length >= 3) {
        markers.push(
          makeTriangleList(
            "polygon_fill",
            index,
            h,
            buildTriangleFan(points),
            withAlpha(VOCC_POLYGON_COLOR, 0.25),
          ),
        );
        markers.push(makeLineLoop("polygon", index, h, points, VOCC_POLYGON_COLOR));
      } else if (points.length === 2) {
        markers.push(makeLineStrip("polygon", index, h, points, VOCC_POLYGON_COLOR, 0.3));
      }
    });

    return { markers };
  },
};

// ── perception_em_msgs.msg.PredictionObstacles ───────────────────────────────
// 已确认发布 topic：/perception/em/prediction；converter 按 schema 覆盖任意 PredictionObstacles topic。
// 内嵌 EmObstacle 继承顶层 taxonomy 版本。
// prediction_obstacle[]: { perception_obstacle: EmObstacle, prediction_trajectory[], is_static, is_caution }

export const predictionObstaclesConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "perception_em_msgs.msg.PredictionObstacles",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const taxonomy = resolveMessageTaxonomy(m);
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const isSafetyVirtualScenePrediction = event.topic === SAFETY_VIRTUAL_SCENE_PREDICTION_TOPIC;
    const predictionObstacles = (m.prediction_obstacle as Obj[] | undefined) ?? [];

    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
    const labelId = { v: 1 };
    const predId = { v: 1 };

    predictionObstacles.forEach((predObs, idx) => {
      const perceptionObs = (predObs.perception_obstacle as Obj | undefined) ?? {};
      if (!shouldShowDebugObstacle(event, perceptionObs.is_debug_obstacle)) {
        return;
      }
      const isStatic = (predObs.is_static as boolean) ?? false;
      const predictionTrajectories = (predObs.prediction_trajectory as Obj[] | undefined) ?? [];

      const pos = (perceptionObs.position as Obj | undefined) ?? {};
      const vel = (perceptionObs.velocity as Obj | undefined) ?? {};
      const theta = (perceptionObs.theta as number) ?? 0;
      const obsId = (perceptionObs.id as number) ?? idx;
      const x = (pos.x as number) ?? 0;
      const y = (pos.y as number) ?? 0;
      const z = (pos.z as number) ?? 0;
      const vx = (vel.x as number) ?? 0;
      const vy = (vel.y as number) ?? 0;
      const vz = (vel.z as number) ?? 0;
      const height = (perceptionObs.height as number) ?? 1;
      const length = (perceptionObs.length as number) ?? 1;
      const width = (perceptionObs.width as number) ?? 1;
      const subType = extractEnumValue(perceptionObs.sub_type, "sub_type");
      const trackingTime = (perceptionObs.tracking_time as number) ?? 0;
      const messageSource = extractEnumValue(perceptionObs.message_source, "message_source");
      const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
      const distance = planarDistance(x, y);

      // Safety virtual scene 的障碍物框固定使用醒目黄；普通 prediction 保留
      // RViz 的动态绿色 / 静态灰色语义。
      let color = isSafetyVirtualScenePrediction
        ? SAFETY_VIRTUAL_SCENE_PREDICTION_COLOR
        : PREDICTION_BOX_COLOR;
      if (isStatic && !isSafetyVirtualScenePrediction) {
        color = { r: 0.5, g: 0.5, b: 0.5, a: 1 };
      }

      markers.push(
        makeCube(
          "box",
          idx,
          h,
          x,
          y,
          z,
          length,
          width,
          height,
          theta,
          withAlpha(color, PREDICTION_BOX_FILL_ALPHA),
        ),
      );
      markers.push(
        makeBoxEdges(
          "edge",
          idx,
          h,
          x,
          y,
          z,
          length,
          width,
          height,
          theta,
          withAlpha(color, EDGE_ALPHA),
        ),
      );
      pushHeadingArrow(
        markers,
        "heading",
        idx,
        h,
        x,
        y,
        z,
        height,
        length,
        theta,
        Math.max(1.4, length * 0.4),
      );
      const statusText = isStatic ? "STATIC" : "MOVING";
      pushDreamviewLabel(
        markers,
        h,
        labelId,
        x,
        y,
        z,
        height,
        `#${obsId} ${getEmObstacleMessageSourceName(messageSource)}`,
        `${formatDistance(distance)} ${speed.toFixed(1)}m/s ${getObjectSubTypeName(subType, taxonomy)}\n${theta.toFixed(2)} ${formatLabelSize(length, width, height)}\n${statusText} track ${trackingTime.toFixed(1)}s`,
        { length, width },
      );

      // 障碍物预测轨迹仅保留最高概率轨迹；颜色复用 planning.traj 的速度渐变，样式单独收窄并降低透明度。
      const primaryTrajectory = sortTrajectoriesByProbability(predictionTrajectories)[0];
      if (primaryTrajectory) {
        const marker = buildPredictionTrajectoryMarker(
          predId.v++,
          h,
          primaryTrajectory.trajectory as Obj[] | undefined,
          speed,
          OBSTACLE_PREDICTION_TRAJECTORY_STYLE,
        );
        if (marker) {
          markers.push(marker);
        }
      }
    });

    return { markers };
  },
};

// ── perception_em_msgs.msg.SensorFrameMessage ─────────────────────────────────
// 已确认发布 topic：/perception/em/inner/obstacles、/perception/nn/fusion_occ；
// converter 按 schema 覆盖任意 SensorFrameMessage topic。
// fusion_occ 在入口按精确 topic 分派到专用渲染，不进入下方多来源缓存。
// ObjectMessage 的 type/sub_type
// 继承顶层 common_header.version；缓存条目保存各自的 taxonomy context。
// frame.detected_objects[] / tracked_objects[] / objects[]: ObjectMessage

export const sensorFrameMessageConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "perception_em_msgs.msg.SensorFrameMessage",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    const stamp = getEffectiveEventTime(event);
    const frameId = normalizeVehicleFrameId(header);

    // Fusion OCC：每帧全量刷新（DELETEALL + 当前 objects），与 inner
    // 缓存/TTL 完全隔离，因此必须先于任何 SensorFrame 缓存更新返回。
    if (isFusionOccTopic(event.topic)) {
      const frame = (m.frame as Obj | undefined) ?? {};
      const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
      renderFusionOccObjects(
        markers,
        makeHeader(frameId, stamp),
        (frame.objects as Obj[] | undefined) ?? [],
      );
      return { markers };
    }

    const taxonomy = resolveMessageTaxonomy(m);
    const sensorFrameId = getSensorFrameId(m, "lidar");
    const frame = (m.frame as Obj | undefined) ?? {};

    const detectedObjects = (frame.detected_objects as Obj[] | undefined) ?? [];
    const trackedObjects = (frame.tracked_objects as Obj[] | undefined) ?? [];
    const objects = (frame.objects as Obj[] | undefined) ?? [];
    const allObjects: Obj[] = [
      ...detectedObjects.map((o) => ({ ...o, _src: "det" }) as Obj),
      ...trackedObjects.map((o) => ({ ...o, _src: "trk" }) as Obj),
      ...objects.map((o) => ({ ...o, _src: "obj" }) as Obj),
    ];
    const source = detectSensorFrameSource(sensorFrameId);
    const nowNs = updateSensorFrameLayerCache(
      event.topic,
      source,
      frameId,
      stamp,
      toNanoSec(event.receiveTime),
      allObjects,
      taxonomy,
    );
    const activeLayers = getActiveSensorFrameLayers(event.topic, nowNs);

    const activeMarkers: Obj[] = [];
    const updatedSourceMarkers: Obj[] = [];
    for (const layer of activeLayers) {
      const layerHeader = makeHeader(layer.frameId, layer.stamp);
      const layerMarkers: Obj[] = [];
      if (layer.source === "radar") {
        renderRadarSensorFrameLayer(
          layerMarkers,
          layerHeader,
          latestRadarSlotsByTopic.get(event.topic) ?? [],
        );
      }
      for (const [cachedObjectKey, cachedObject] of layer.objectsByKey) {
        const obj = cachedObject.object;
        const objectKey = `${layer.source}|${cachedObjectKey}`;
        const markerId = sensorFrameMarkerId(objectKey);
        if (layer.source === "lidar") {
          renderLidarSensorFrameObject(
            layerMarkers,
            layerHeader,
            markerId,
            obj,
            cachedObject.taxonomy,
          );
        } else if (layer.source !== "radar") {
          renderGenericSensorFrameObject(
            layerMarkers,
            layerHeader,
            markerId,
            objectKey,
            obj,
            layer.source,
            cachedObject.taxonomy,
          );
        }
      }
      activeMarkers.push(...layerMarkers);
      if (layer.source === source) {
        updatedSourceMarkers.push(...layerMarkers);
      }
    }

    const previousMarkerIdentitiesBySource =
      latestSensorFrameMarkerIdentitiesByTopic.get(event.topic) ?? new Map();
    const nextMarkerIdentitiesBySource = new Map(previousMarkerIdentitiesBySource);
    const deleteMarkers: Obj[] = [];

    for (const layer of activeLayers) {
      const currentMarkerIdentities = new Map<string, SensorFrameMarkerIdentity>();
      const layerMarkers = activeMarkers.filter(
        (marker) => typeof marker.ns === "string" && marker.ns.startsWith(`${layer.source}/`),
      );
      for (const marker of layerMarkers) {
        const key = markerIdentityKey(marker);
        if (key != undefined) {
          currentMarkerIdentities.set(key, { ns: marker.ns as string, id: marker.id as number });
        }
      }
      const previousMarkerIdentities = previousMarkerIdentitiesBySource.get(layer.source);
      for (const [key, identity] of previousMarkerIdentities ?? []) {
        if (!currentMarkerIdentities.has(key)) {
          deleteMarkers.push(makeDelete(frameId, stamp, identity.ns, identity.id));
        }
      }
      nextMarkerIdentitiesBySource.set(layer.source, currentMarkerIdentities);
    }

    const layersForTopic = latestSensorFrameLayersByTopic.get(event.topic);
    if (layersForTopic != undefined && nowNs != undefined) {
      for (const [source, layer] of layersForTopic) {
        const layerAgeNs = nowNs - layer.receiveTimeNs;
        const layerRetireTtlNs =
          source === "radar"
            ? timePolicy.sensorFrame.radarLayerTtl.durationNs
            : timePolicy.sensorFrame.layerTtl.durationNs;
        const isRetired = layerAgeNs > layerRetireTtlNs;
        if (!isRetired) {
          continue;
        }
        for (const identity of nextMarkerIdentitiesBySource.get(source)?.values() ?? []) {
          deleteMarkers.push(makeDelete(frameId, stamp, identity.ns, identity.id));
        }
        nextMarkerIdentitiesBySource.delete(source);
      }
    }
    latestSensorFrameMarkerIdentitiesByTopic.set(event.topic, nextMarkerIdentitiesBySource);

    return { markers: [...deleteMarkers, ...updatedSourceMarkers] };
  },
};

// ── platoon_control_msgs.msg.PlatoonState ────────────────────────────────────
// 领航车图层不再用 PSC 选车；该 schema converter 仅保留空 marker 输出。

export const pscStateOutputConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "platoon_control_msgs.msg.PlatoonState",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter() {
    return { markers: [] };
  },
};

// ── perception_em_msgs.msg.PredictionLeadVehicles ─────────────────────────────
// 主、从 predictionleadervehicle topic 直接拥有领航车模型；同 schema 的其他 topic 保留通用诊断样式。
// prediction_lead_vehicle[]: { id, prediction_obstacle: PredictionObstacle }
function buildPredictionLeadVehicleModelMarkers(
  message: Obj,
  header: Obj,
  taxonomy: ObjectTaxonomyContext,
): Obj[] {
  const frameId = typeof header.frame_id === "string" ? header.frame_id : "vehicle";
  const markers: Obj[] = [makeDeleteAll(frameId, header.stamp)];
  const entries = Array.isArray(message.prediction_lead_vehicle)
    ? (message.prediction_lead_vehicle as Obj[])
    : [];
  const sortedEntries = entries
    .map((entry, originalIndex) => ({ entry, originalIndex, id: Number(entry.id) }))
    .sort((a, b) => {
      const aId = Number.isFinite(a.id) ? a.id : Number.MAX_SAFE_INTEGER;
      const bId = Number.isFinite(b.id) ? b.id : Number.MAX_SAFE_INTEGER;
      const idDifference = aId - bId;
      return idDifference !== 0 ? idDifference : a.originalIndex - b.originalIndex;
    });
  const labelId = { v: 1 };

  sortedEntries.forEach(({ entry: leadVehicle, originalIndex }, slot) => {
    const predictionObstacle = (leadVehicle.prediction_obstacle as Obj | undefined) ?? {};
    const perceptionObstacle = (predictionObstacle.perception_obstacle as Obj | undefined) ?? {};
    const position = (perceptionObstacle.position as Obj | undefined) ?? {};
    const velocity = (perceptionObstacle.velocity as Obj | undefined) ?? {};
    const x = Number(position.x);
    const y = Number(position.y);
    const z = Number(position.z ?? 0);
    const theta = Number(perceptionObstacle.theta ?? 0);
    const length = Number(perceptionObstacle.length);
    const width = Number(perceptionObstacle.width);
    const height = Number(perceptionObstacle.height);
    const embeddedTrailerAngle = Number(leadVehicle.tralier_angle);
    const trailerAngle =
      leadVehicle.tralier_valid === true && Number.isFinite(embeddedTrailerAngle)
        ? embeddedTrailerAngle
        : 0;
    const geometry = buildLeadDisplayGeometry(x, y, z, theta, length, width, height, trailerAngle);
    if (!geometry) {
      return;
    }

    const markerId = slot + 1;
    const tractor = geometry.tractor;
    markers.push(
      makeCube(
        "lead_vehicle",
        markerId,
        header,
        tractor.x,
        tractor.y,
        tractor.z,
        tractor.length,
        tractor.width,
        tractor.height,
        tractor.theta,
        withAlpha(tractor.color, 0.4),
      ),
    );
    const trailer = geometry.trailer;
    if (trailer) {
      markers.push(
        makeCube(
          "trailer",
          markerId,
          header,
          trailer.x,
          trailer.y,
          trailer.z,
          trailer.length,
          trailer.width,
          trailer.height,
          trailer.theta,
          withAlpha(trailer.color, 0.4),
        ),
      );
    }

    const vx = Number(velocity.x ?? 0);
    const vy = Number(velocity.y ?? 0);
    const vz = Number(velocity.z ?? 0);
    const speed = Math.hypot(
      Number.isFinite(vx) ? vx : 0,
      Number.isFinite(vy) ? vy : 0,
      Number.isFinite(vz) ? vz : 0,
    );
    const distance = Math.hypot(x, y);
    const leadId = Number(leadVehicle.id);
    const obstacleId = Number(perceptionObstacle.id);
    const displayId = Number.isFinite(obstacleId)
      ? obstacleId
      : Number.isFinite(leadId)
        ? leadId
        : originalIndex;
    const subType = extractEnumValue(perceptionObstacle.sub_type, "sub_type");
    pushDreamviewLabel(
      markers,
      header,
      labelId,
      tractor.x,
      tractor.y,
      tractor.z - tractor.height / 2,
      tractor.height,
      `LEAD#${displayId}`,
      `${formatDistance(distance)} ${speed.toFixed(1)}m/s ${getObjectSubTypeName(subType, taxonomy)}`,
      { color: LEAD_TRACTOR_COLOR, length: tractor.length, width: tractor.width },
    );

    const trajectories = (predictionObstacle.prediction_trajectory as Obj[] | undefined) ?? [];
    const primaryTrajectory = sortTrajectoriesByProbability(trajectories)[0];
    if (primaryTrajectory) {
      const trajectoryMarker = buildPredictionTrajectoryMarker(
        markerId,
        header,
        primaryTrajectory.trajectory as Obj[] | undefined,
        speed,
      );
      if (trajectoryMarker) {
        markers.push(trajectoryMarker);
      }
    }
  });
  return markers;
}

export const predictionLeadVehiclesConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "perception_em_msgs.msg.PredictionLeadVehicles",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const taxonomy = resolveMessageTaxonomy(m);
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const leadVehicles = (m.prediction_lead_vehicle as Obj[] | undefined) ?? [];
    if (isLeadVehiclePredictionTopic(event.topic)) {
      return { markers: buildPredictionLeadVehicleModelMarkers(m, h, taxonomy) };
    }

    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
    const labelId = { v: 1 };
    const predId = { v: 1 };

    // V2V 领航车用金色系（来源标识例外）
    const gold: Color = { r: 1, g: 0.8, b: 0, a: 1 };

    leadVehicles.forEach((leadVeh, idx) => {
      const leadId = (leadVeh.id as number) ?? idx;
      const predObs = (leadVeh.prediction_obstacle as Obj | undefined) ?? {};
      const perceptionObs = (predObs.perception_obstacle as Obj | undefined) ?? {};
      const predictionTrajectories = (predObs.prediction_trajectory as Obj[] | undefined) ?? [];

      const pos = (perceptionObs.position as Obj | undefined) ?? {};
      const vel = (perceptionObs.velocity as Obj | undefined) ?? {};
      const theta = (perceptionObs.theta as number) ?? 0;
      const x = (pos.x as number) ?? 0;
      const y = (pos.y as number) ?? 0;
      const z = (pos.z as number) ?? 0;
      const vx = (vel.x as number) ?? 0;
      const vy = (vel.y as number) ?? 0;
      const vz = (vel.z as number) ?? 0;
      const height = (perceptionObs.height as number) ?? 1;
      const length = (perceptionObs.length as number) ?? 1;
      const width = (perceptionObs.width as number) ?? 1;
      const subType = extractEnumValue(perceptionObs.sub_type, "sub_type");
      const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
      const distance = planarDistance(x, y);
      markers.push(
        makeCube("box", idx, h, x, y, z, length, width, height, theta, withAlpha(gold, FILL_ALPHA)),
      );
      markers.push(
        makeBoxEdges(
          "edge",
          idx,
          h,
          x,
          y,
          z,
          length,
          width,
          height,
          theta,
          withAlpha(gold, EDGE_ALPHA),
        ),
      );
      pushHeadingArrow(
        markers,
        "heading",
        idx,
        h,
        x,
        y,
        z,
        height,
        length,
        theta,
        Math.max(1.4, length * 0.4),
      );
      pushFocusFootprint(
        markers,
        h,
        idx,
        x,
        y,
        z,
        length,
        width,
        theta,
        { r: 1, g: 0.84, b: 0.16, a: 0.92 },
        0.14,
      );
      pushDreamviewLabel(
        markers,
        h,
        labelId,
        x,
        y,
        z,
        height,
        `LEAD#${leadId}`,
        `${formatDistance(distance)} ${speed.toFixed(1)}m/s ${getObjectSubTypeName(subType, taxonomy)}`,
        { color: gold, length, width },
      );

      const primaryTrajectory = sortTrajectoriesByProbability(predictionTrajectories)[0];
      if (primaryTrajectory) {
        const marker = buildPredictionTrajectoryMarker(
          predId.v++,
          h,
          primaryTrajectory.trajectory as Obj[] | undefined,
          speed,
        );
        if (marker) {
          markers.push(marker);
        }
      }
    });

    return { markers };
  },
};

// ── perception_em_msgs.msg.TrailerDetection ───────────────────────────────────
// 已确认发布 topic：/perception/em/inner/lidar_trailer_detection、
// /v2v/perception/em/inner/lidar_trailer_detection；converter 按 schema 覆盖任意 TrailerDetection topic。
// 该 schema 仅展示自身检测轮廓，不再参与领航车模型。
// 该 schema 没有 type/sub_type。
// head_pts[]: Vector3D (牵引车), body_pts[]: Vector3D (挂车), angle: 铰接角

export const trailerDetectionConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "perception_em_msgs.msg.TrailerDetection",
  toSchemaName: "visualization_msgs.msg.MarkerArray",
  converter(msg: unknown, event) {
    const m = msg as Obj;
    const header = m.header as Obj | undefined;
    const frameId = normalizeVehicleFrameId(header);
    const stamp = getEffectiveEventTime(event);
    const h = makeHeader(frameId, stamp);
    const valid = (m.valid as boolean) ?? false;
    const angle = (m.angle as number) ?? 0;
    const headPts = (m.head_pts as Obj[] | undefined) ?? [];
    const bodyPts = (m.body_pts as Obj[] | undefined) ?? [];
    const markers: Obj[] = [makeDeleteAll(frameId, stamp)];
    const labelId = { v: 1 };

    if (headPts.length > 1) {
      const headPoints = headPts.map((p) => ({
        x: (p.x as number) ?? 0,
        y: (p.y as number) ?? 0,
        z: (p.z as number) ?? 0,
      }));
      markers.push(makeLineStrip("head", 0, h, headPoints, TRAILER_DETECT_HEAD_COLOR, 0.2));
      const c = headPoints[Math.floor(headPoints.length / 2)]!;
      markers.push(
        makeText(
          "label",
          labelId.v++,
          h,
          c.x,
          c.y,
          c.z + 0.5,
          "TRAC",
          withAlpha(TRAILER_DETECT_HEAD_COLOR, 1),
          TRAILER_LABEL_FONT_SIZE,
          true,
        ),
      );
    }

    if (bodyPts.length > 1) {
      const bodyPoints = bodyPts.map((p) => ({
        x: (p.x as number) ?? 0,
        y: (p.y as number) ?? 0,
        z: (p.z as number) ?? 0,
      }));
      markers.push(makeLineStrip("body", 0, h, bodyPoints, TRAILER_DETECT_BODY_COLOR, 0.2));
      const c = bodyPoints[Math.floor(bodyPoints.length / 2)]!;
      markers.push(
        makeText(
          "label",
          labelId.v++,
          h,
          c.x,
          c.y,
          c.z + 0.5,
          "TRAILER",
          withAlpha(TRAILER_DETECT_BODY_COLOR, 1),
          TRAILER_LABEL_FONT_SIZE,
          true,
        ),
      );
    }

    if (headPts.length > 0 || bodyPts.length > 0) {
      const firstPt = (headPts[0] as Obj | undefined) ?? (bodyPts[0] as Obj | undefined) ?? {};
      const statusText = valid ? "有效" : "无效";
      const angleDeg = ((angle * 180) / Math.PI).toFixed(1);
      markers.push(
        makeText(
          "label",
          labelId.v++,
          h,
          (firstPt.x as number) ?? 0,
          (firstPt.y as number) ?? 0,
          ((firstPt.z as number) ?? 0) + 1,
          `${statusText} ∠${angleDeg}°`,
          { r: 1, g: 1, b: 1, a: 1 },
          TRAILER_STATUS_LABEL_FONT_SIZE,
          true,
        ),
      );
    }

    return { markers };
  },
};
