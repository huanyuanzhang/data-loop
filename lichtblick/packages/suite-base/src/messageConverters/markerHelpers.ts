// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 共享 Marker 构造工具与语义配色表。
// 所有视觉类 converter 输出 visualization_msgs.msg.MarkerArray，
// 利用 marker.ns 在 3D 面板 settings 树中获得按元素类型的显隐子开关。

export type Obj = Record<string, unknown>;

export type Vec3 = { x: number; y: number; z: number };
export type Color = { r: number; g: number; b: number; a: number };
type DashLineOptions = { dashLength?: number; gapLength?: number };
type TextOptions = {
  backgroundAlpha?: number;
  screenOffset?: { x: number; y: number };
  worldFontSize?: number;
  screenFontSize?: number;
  renderOrder?: number;
};

// ── Marker type / action 常量 ──────────────────────────────────────────────
export const MARKER_ARROW = 0;
export const MARKER_CUBE = 1;
export const MARKER_SPHERE = 2;
export const MARKER_LINE_STRIP = 4;
export const MARKER_LINE_LIST = 5;
export const MARKER_SPHERE_LIST = 7;
export const MARKER_TEXT_VIEW_FACING = 9;
export const MARKER_MESH_RESOURCE = 10;
export const MARKER_POINTS = 8;
export const MARKER_TRIANGLE_LIST = 11;

export const ACTION_ADD = 0;
export const ACTION_DELETE = 2;
export const ACTION_DELETEALL = 3;
export const RIBBON_LINE_MESH_RESOURCE = "dviz://line/ribbon";

// ── 语义配色（对齐 Dreamview obstacleColorMapping；颜色范围 0–1）─────────────
// 颜色定义已迁移至 ./colors.ts（EM_TYPE_COLORS），便于图例等模块复用。
import { EM_TYPE_COLORS } from "./colors";
const C_PEDESTRIAN = EM_TYPE_COLORS.PEDESTRIAN;
const C_BICYCLE = EM_TYPE_COLORS.BICYCLE;
const C_VEHICLE = EM_TYPE_COLORS.VEHICLE;
const C_TRAFFICCONE = EM_TYPE_COLORS.TRAFFICCONE;
const C_UNKNOWN = EM_TYPE_COLORS.UNKNOWN;
const C_UNKNOWN_MOVABLE = EM_TYPE_COLORS.UNKNOWN_MOVABLE;
const C_UNKNOWN_UNMOVABLE = EM_TYPE_COLORS.UNKNOWN_UNMOVABLE;
const C_DEFAULT = EM_TYPE_COLORS.DEFAULT;

export function withAlpha(c: Color, a: number): Color {
  return { r: c.r, g: c.g, b: c.b, a };
}

// 通用类型枚举（perception_em/nn Type、ObjectType 共用语义）
// 0 UNKNOWN, 1 UNKNOWN_MOVABLE, 2 UNKNOWN_UNMOVABLE, 3 PEDESTRIAN, 4 BICYCLE, 5 VEHICLE, 6 BARRIER/MAX
export function colorForType(type: number): Color {
  switch (type) {
    case 0:
      return C_UNKNOWN;
    case 1:
      return C_UNKNOWN_MOVABLE;
    case 2:
      return C_UNKNOWN_UNMOVABLE;
    case 3:
      return C_PEDESTRIAN;
    case 4:
      return C_BICYCLE;
    case 5:
      return C_VEHICLE;
    case 6:
      return C_DEFAULT;
    default:
      return C_DEFAULT;
  }
}

// EmObstacle / ObjectSubType 语义配色；优先级高于 type。
export function colorForSubType(subType: number, fallbackType?: number): Color {
  switch (subType) {
    case 0:
      return fallbackType != undefined ? colorForType(fallbackType) : C_UNKNOWN;
    case 1:
      return C_UNKNOWN_MOVABLE;
    case 2:
      return C_UNKNOWN_UNMOVABLE;
    case 3:
    case 4:
    case 5:
    case 6:
    case 30:
    case 31:
      return C_VEHICLE;
    case 7:
    case 8:
    case 9:
      return C_BICYCLE;
    case 10:
      return C_PEDESTRIAN;
    case 11:
    case 14:
    case 15:
      return C_TRAFFICCONE;
    case 12:
    case 13:
      return C_UNKNOWN_MOVABLE;
    case 16:
    case 17:
    case 18:
    case 19:
    case 20:
    case 21:
    case 22:
    case 23:
    case 24:
    case 25:
    case 26:
    case 27:
    case 28:
    case 29:
      return C_UNKNOWN_UNMOVABLE;
    // New ObjectSubType values describe EM processing semantics rather than a new visual class.
    // Keep their color aligned with the parent type until dedicated product colors are defined.
    case 32:
    case 33:
    case 34:
    case 35:
      return fallbackType != undefined ? colorForType(fallbackType) : C_DEFAULT;
    default:
      return fallbackType != undefined ? colorForType(fallbackType) : C_DEFAULT;
  }
}

export function colorForObstacle(type: number | undefined, subType: number | undefined): Color {
  if (typeof subType === "number") {
    return colorForSubType(subType, type);
  }
  if (typeof type === "number") {
    return colorForType(type);
  }
  return C_DEFAULT;
}

// ── header / 四元数 ─────────────────────────────────────────────────────────
export function makeHeader(frameId: string, stamp: unknown): Obj {
  return { frame_id: frameId, stamp };
}

export function yawToQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  const half = yaw * 0.5;
  return { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) };
}

// ── 每帧第一个 marker：清除上一帧整个 topic 的全部 marker ─────────────────────
export function makeDeleteAll(frameId: string, stamp: unknown): Obj {
  return {
    header: makeHeader(frameId, stamp),
    ns: "",
    id: 0,
    type: 0,
    action: ACTION_DELETEALL,
    points: [],
    colors: [],
    pose: undefined,
    scale: undefined,
    color: undefined,
    lifetime: undefined,
    frame_locked: false,
    texture_resource: "",
    texture: undefined,
    text: "",
    mesh_resource: "",
    mesh_file: undefined,
    mesh_use_embedded_materials: false,
  };
}

export function makeDelete(frameId: string, stamp: unknown, ns: string, id: number): Obj {
  return {
    ...makeDeleteAll(frameId, stamp),
    ns,
    id,
    action: ACTION_DELETE,
  };
}

// 基础 marker 模板（填充各 type 需要的字段，其余给安全默认值）
function baseMarker(ns: string, id: number, header: Obj, type: number): Obj {
  return {
    header,
    ns,
    id,
    type,
    action: ACTION_ADD,
    pose: { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
    scale: { x: 1, y: 1, z: 1 },
    color: { r: 1, g: 1, b: 1, a: 1 },
    points: [],
    colors: [],
    lifetime: undefined,
    frame_locked: false,
    texture_resource: "",
    texture: undefined,
    text: "",
    mesh_resource: "",
    mesh_file: undefined,
    mesh_use_embedded_materials: false,
  };
}

// ── 半透明填充包围盒（CUBE）─────────────────────────────────────────────────
// x/y/z 为底面中心，内部自动 +h/2
export function makeCube(
  ns: string,
  id: number,
  header: Obj,
  x: number,
  y: number,
  z: number,
  l: number,
  w: number,
  h: number,
  yaw: number,
  color: Color,
): Obj {
  const m = baseMarker(ns, id, header, MARKER_CUBE);
  m.pose = {
    position: { x, y, z: z + h / 2 },
    orientation: yawToQuat(yaw),
  };
  m.scale = { x: l, y: w, z: h };
  m.color = color;
  return m;
}

// ── 包围盒线框（LINE_LIST，12 条棱边 = 24 点）────────────────────────────────
// x/y/z 为底面中心；在车体系算 8 角点后按 yaw 旋转平移到世界系
export function makeBoxEdges(
  ns: string,
  id: number,
  header: Obj,
  x: number,
  y: number,
  z: number,
  l: number,
  w: number,
  h: number,
  yaw: number,
  color: Color,
  width = 0.06,
): Obj {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const hl = l / 2;
  const hw = w / 2;

  // 车体系 8 角点：底面 4 (z=0) + 顶面 4 (z=h)
  const local: Vec3[] = [
    { x: hl, y: hw, z: 0 },
    { x: hl, y: -hw, z: 0 },
    { x: -hl, y: -hw, z: 0 },
    { x: -hl, y: hw, z: 0 },
    { x: hl, y: hw, z: h },
    { x: hl, y: -hw, z: h },
    { x: -hl, y: -hw, z: h },
    { x: -hl, y: hw, z: h },
  ];
  const world = local.map((p) => ({
    x: x + p.x * cos - p.y * sin,
    y: y + p.x * sin + p.y * cos,
    z: z + p.z,
  }));

  // 12 条棱：底面 4 + 顶面 4 + 竖直 4
  const edges: [number, number][] = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
    [4, 5],
    [5, 6],
    [6, 7],
    [7, 4],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ];
  const points: Vec3[] = [];
  for (const [a, b] of edges) {
    points.push(world[a]!, world[b]!);
  }

  const m = baseMarker(ns, id, header, MARKER_LINE_LIST);
  m.scale = { x: width, y: 0, z: 0 };
  m.color = color;
  m.points = points;
  return m;
}

// ── 连线（LINE_STRIP）───────────────────────────────────────────────────────
export function makeLineStrip(
  ns: string,
  id: number,
  header: Obj,
  points: Vec3[],
  color: Color,
  width = 0.1,
): Obj {
  const m = baseMarker(ns, id, header, MARKER_LINE_STRIP);
  m.scale = { x: width, y: 0, z: 0 };
  m.color = color;
  m.points = points;
  return m;
}

export function makeWideLineStrip(
  ns: string,
  id: number,
  header: Obj,
  points: Vec3[],
  color: Color,
  width = 0.1,
): Obj {
  const marker = makeLineStrip(ns, id, header, points, color, width);
  // LINE_STRIP does not otherwise use mesh_resource. Reuse this standard Marker field so the
  // renderer hint survives schema-based converter normalization.
  marker.mesh_resource = RIBBON_LINE_MESH_RESOURCE;
  return marker;
}

export function makeDashedLineStrip(
  ns: string,
  id: number,
  header: Obj,
  points: Vec3[],
  color: Color,
  width = 0.1,
  options: DashLineOptions = {},
): Obj {
  const m = makeLineStrip(ns, id, header, points, color, width);
  m.scale = {
    x: width,
    y: options.dashLength ?? 0.8,
    z: options.gapLength ?? 0.5,
  };
  return m;
}

// ── 线段集合（LINE_LIST）───────────────────────────────────────────────────
export function makeLineList(
  ns: string,
  id: number,
  header: Obj,
  points: Vec3[],
  color: Color,
  width = 0.08,
): Obj {
  const m = baseMarker(ns, id, header, MARKER_LINE_LIST);
  m.scale = { x: width, y: 0, z: 0 };
  m.color = color;
  m.points = points;
  return m;
}

// 闭合线框（用 LINE_STRIP 首尾相连）
export function makeLineLoop(
  ns: string,
  id: number,
  header: Obj,
  points: Vec3[],
  color: Color,
  width = 0.08,
): Obj {
  const closed = points.length > 0 ? [...points, points[0]!] : points;
  return makeLineStrip(ns, id, header, closed, color, width);
}

// ── 矢量箭头（ARROW，用起止两点定义）─────────────────────────────────────────
export function makeArrow(
  ns: string,
  id: number,
  header: Obj,
  from: Vec3,
  to: Vec3,
  color: Color,
  shaftDiameter = 0.12,
  headDiameter = 0.25,
  headLength = 0.3,
): Obj {
  const m = baseMarker(ns, id, header, MARKER_ARROW);
  m.scale = { x: shaftDiameter, y: headDiameter, z: headLength };
  m.color = color;
  m.points = [from, to];
  return m;
}

// ── 单个球体（SPHERE）────────────────────────────────────────────────────────
export function makeSphere(
  ns: string,
  id: number,
  header: Obj,
  center: Vec3,
  color: Color,
  diameterX = 0.3,
  diameterY = diameterX,
  diameterZ = diameterX,
): Obj {
  const m = baseMarker(ns, id, header, MARKER_SPHERE);
  m.pose = {
    position: center,
    orientation: { x: 0, y: 0, z: 0, w: 1 },
  };
  m.scale = { x: diameterX, y: diameterY, z: diameterZ };
  m.color = color;
  return m;
}

// ── 点列（POINTS）───────────────────────────────────────────────────────────
export function makePoints(
  ns: string,
  id: number,
  header: Obj,
  points: Vec3[],
  color: Color,
  size = 0.2,
): Obj {
  const m = baseMarker(ns, id, header, MARKER_POINTS);
  m.scale = { x: size, y: size, z: size };
  m.color = color;
  m.points = points;
  return m;
}

// ── 点列（SPHERE_LIST）──────────────────────────────────────────────────────
export function makeSphereList(
  ns: string,
  id: number,
  header: Obj,
  points: Vec3[],
  color: Color,
  diameter = 0.3,
): Obj {
  const m = baseMarker(ns, id, header, MARKER_SPHERE_LIST);
  m.scale = { x: diameter, y: diameter, z: diameter };
  m.color = color;
  m.points = points;
  return m;
}

// ── 三角面（TRIANGLE_LIST）─────────────────────────────────────────────────
export function makeTriangleList(
  ns: string,
  id: number,
  header: Obj,
  points: Vec3[],
  color: Color,
): Obj {
  const m = baseMarker(ns, id, header, MARKER_TRIANGLE_LIST);
  m.color = color;
  m.points = points;
  return m;
}

// ── 图片/模型资源（MESH_RESOURCE）───────────────────────────────────────────
export function makeMeshResource(
  ns: string,
  id: number,
  header: Obj,
  x: number,
  y: number,
  z: number,
  yaw: number,
  scale: Vec3,
  meshResource: string,
  color: Color = { r: 1, g: 1, b: 1, a: 1 },
): Obj {
  const m = baseMarker(ns, id, header, MARKER_MESH_RESOURCE);
  m.pose = {
    position: { x, y, z },
    orientation: yawToQuat(yaw),
  };
  m.scale = scale;
  m.color = color;
  m.mesh_resource = meshResource;
  m.mesh_use_embedded_materials = true;
  return m;
}

// ── 文本标签（TEXT_VIEW_FACING；font size = scale.z, scale.x/y 必须 0）────────
// SPEED_COLOR_MAX 已迁移至 ./colors.ts，此处 import 供本文件使用并 re-export 保持向后兼容
import { SPEED_COLOR_MAX } from "./colors";
export { SPEED_COLOR_MAX };

const TRAJ_COLOR_BAR: Color[] = (() => {
  const colors: Color[] = [];
  for (let i = 0; i < 115; i++) {
    colors.push({ r: (140 + i) / 255, g: 0, b: 0, a: 1 });
  }
  for (let i = 0; i < 255; i++) {
    colors.push({ r: 1, g: i / 255, b: 0, a: 1 });
  }
  for (let i = 0; i < 255; i++) {
    colors.push({ r: 1 - i / 255, g: 1, b: i / 255, a: 1 });
  }
  for (let i = 0; i < 255; i++) {
    colors.push({ r: 0, g: 1 - i / 255, b: 1, a: 1 });
  }
  for (let i = 0; i < 115; i++) {
    colors.push({ r: 0, g: 0, b: 1 - i / 255, a: 1 });
  }
  return colors;
})();

export function speedToTrajectoryColor(speed: number): Color {
  const rate = Math.min(1, Math.max(0, 1.0 - speed / SPEED_COLOR_MAX));
  const index = Math.min(TRAJ_COLOR_BAR.length - 1, Math.floor(rate * TRAJ_COLOR_BAR.length));
  return TRAJ_COLOR_BAR[index]!;
}

export function makeText(
  ns: string,
  id: number,
  header: Obj,
  x: number,
  y: number,
  z: number,
  text: string,
  color: Color,
  fontSize = 0.4,
  scaleInvariant = false,
  labelScreenRight = false,
  options: TextOptions = {},
): Obj {
  const m = baseMarker(ns, id, header, MARKER_TEXT_VIEW_FACING);
  m.pose = {
    position: { x, y, z },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
  };
  // TEXT_VIEW_FACING still carries its font size in scale.z.
  // When scale_invariant=true, this value is interpreted as a fixed screen-space size.
  m.scale = { x: 0, y: 0, z: fontSize };
  m.color = color;
  m.text = text;
  m.scale_invariant = scaleInvariant;
  m.label_screen_right = labelScreenRight;
  if (options.backgroundAlpha != undefined) {
    m.label_background_alpha = options.backgroundAlpha;
  }
  if (options.screenOffset != undefined) {
    m.label_screen_offset = options.screenOffset;
  }
  if (options.worldFontSize != undefined) {
    m.label_world_font_size = options.worldFontSize;
  }
  if (options.screenFontSize != undefined) {
    m.label_screen_font_size = options.screenFontSize;
  }
  if (options.renderOrder != undefined) {
    m.label_render_order = options.renderOrder;
  }
  return m;
}
