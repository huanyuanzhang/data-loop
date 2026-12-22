// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 前向 4D 雷达专用扩展（替代原 messageConverters/fourDRadarConverter）：
// 直接订阅当前板卡的 /data_interface/sensor/front_4d_radar 原始消息 + 自车速度（/localization/output
// 的 velocity_in_vehicle），在扩展内部完成坐标/速度修正后生成 MarkerArray，交给顶层
// Markers 扩展渲染（topic 为原始雷达 topic，设置树中按 topic 显隐）。
//
// 协议约束：前向 4D 雷达槽位 0-255，仅 1-128 可容纳目标，仅 track_status 1-4 为活跃
// 航迹，其余槽位可能是陈旧/未初始化数据，不得进入场景。
// 坐标：雷达上报坐标直接按车体系（vehicle）使用，不再额外叠加固定纵向偏移。
// 速度：雷达上报的是相对自车的速度，加自车速度（localization 输出的车体系绝对速度）
// 得到绝对速度，用于静止/动态判定与速度箭头；未获得自车速度时按 0 处理（保持相对速度
// 行为）。
// 渲染：按协议 type 绘制俯视矢量图标；行人（type 7）用 assets/person.png、
// 摩托车（type 6）用 assets/motor.png，均以 billboard 贴片渲染；car/truck 用感知
// 尺寸外框，可穿可越画空心圆、其余实心；静止红/运动黄，标签放目标右侧。

import { fromNanoSec, toNanoSec } from "@lichtblick/rostime";
import { MessageEvent } from "@lichtblick/suite";
import { getEffectiveEventTime } from "@lichtblick/suite-base/util/messageTime";
import { timePolicy } from "@lichtblick/suite-base/util/timePolicy";

import { Markers, normalizeMarker } from "./Markers";
import iconMotorcycle from "../../../assets/motor.png";
import iconPedestrian from "../../../assets/person.png";
import {
  FOUR_D_RADAR_LABEL_COLOR,
  FOUR_D_RADAR_MOVING_COLOR,
  FOUR_D_RADAR_STATIC_COLOR,
} from "../../../messageConverters/colors";
import { normalizeVehicleFrameId } from "../../../messageConverters/coordinateFrames";
import {
  type Color,
  type Obj,
  type Vec3,
  makeArrow,
  makeDeleteAll,
  makeHeader,
  makeLineLoop,
  makeMeshResource,
  makeText,
  makeTriangleList,
  speedToTrajectoryColor,
  withAlpha,
} from "../../../messageConverters/markerHelpers";
import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { SceneExtension } from "../SceneExtension";
import { resolveBoardTopic, type BoardMode } from "../boardTopics";
import { Marker } from "../ros";

export const FRONT_4D_RADAR_TOPIC = "/data_interface/sensor/front_4d_radar";
const FRONT_4D_RADAR_SCHEMA = "canbus_sensor_msgs.msg.DeepwayFourDRadarObsArray";
// 自车速度来源：/localization/output（localization_msgs.msg.LocalizeOutput）的
// local_localize_result.velocity_in_vehicle（车体系速度，x 前正）。相比 CAN 总线的
// Vehicle.vehicle_speed，定位融合输出更精确且带横向分量。
const EGO_LOCALIZATION_TOPIC = "/localization/output";
const EGO_LOCALIZATION_SCHEMAS = new Set([
  "localization_msgs/LocalizeOutput",
  "localization_msgs/msg/LocalizeOutput",
  "localization_msgs.msg.LocalizeOutput",
  "ros.localization_msgs.LocalizeOutput",
]);
const VEHICLE_FRAME_ID = "vehicle";

const MIN_VALID_TARGET_ID = 1;
const MAX_VALID_TARGET_ID = 128;
const MIN_ACTIVE_TRACK_STATUS = 1;
const MAX_ACTIVE_TRACK_STATUS = 4;
// 绝对速度阈值（m/s）：≤ 该值视为静止目标（红色），否则为运动目标（黄色）。
const STATIC_SPEED_THRESHOLD = 0.5;
// 雷达消息超过该时长未更新则清空场景（seek/回放暂停时避免残留）。
const FRONT_4D_RADAR_TIMEOUT_NS = timePolicy.frontRadar.durationNs;
// 感知尺寸下限（m）：target_length/target_width 低于该值视为雷达未测到有效尺寸，
// 此时车/卡车回退为固定矢量图标，避免画出退化小框。
const MIN_VALID_TARGET_SIZE = 0.3;
// 图标与标签尺寸（车体系，米）。
const ICON_Z = 0.3; // 图标绘制高度（地面略上方）
const ICON_FILL_ALPHA = 0.85; // 实心图标填充不透明度
const ICON_OUTLINE_WIDTH = 0.07; // 空心轮廓线宽
// 标签使用世界字号；渲染器按相机方向将其左边缘放在图标的屏幕右侧。
// 与图标保持同一平面，避免带俯角的相机把高度差投影为屏幕上方偏移。
const LABEL_Z = ICON_Z + 0.01;
const LABEL_FONT_SIZE = 0.16;
// 行人/摩托车使用 PNG 图标以 billboard 贴片渲染（MESH_RESOURCE#billboard）：
// 行人用 assets/person.png，摩托车用 assets/motor.png（均 64×64 方图）；
// scale 按 CSS 像素解释、屏幕尺寸恒定，图标高 24px。
const BILLBOARD_ICON_HEIGHT = 24;

type CachedRadarMessage = { message: Obj; receiveTime: bigint };

function finiteNumber(value: unknown, fallback = 0): number {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : fallback;
}

function firstFiniteNumber(...values: unknown[]): number {
  for (const value of values) {
    const numberValue = Number(value);
    if (Number.isFinite(numberValue)) {
      return numberValue;
    }
  }
  return 0;
}

/** Returns true only for the 128 target slots defined by the front 4D radar protocol. */
function isValidFourDRadarTargetId(value: unknown): boolean {
  const id = Number(value);
  return Number.isInteger(id) && id >= MIN_VALID_TARGET_ID && id <= MAX_VALID_TARGET_ID;
}

/** Returns true only for protocol-defined active track states: detected through single-frame. */
function hasActiveFourDRadarTrackStatus(value: unknown): boolean {
  const trackStatus = Number(value);
  return (
    Number.isInteger(trackStatus) &&
    trackStatus >= MIN_ACTIVE_TRACK_STATUS &&
    trackStatus <= MAX_ACTIVE_TRACK_STATUS
  );
}

function getRadarTypeName(type: number): string {
  // 标签用短名，避免多目标时文字铺满画面。
  switch (type) {
    case 0:
      return "mp";
    case 1:
      return "ovr";
    case 2:
      return "pas";
    case 3:
      return "obs";
    case 4:
      return "truck";
    case 5:
      return "car";
    case 6:
      return "mot";
    case 7:
      return "ped";
    case 8:
      return "oth";
    default:
      return "unk";
  }
}

// ── 类别图标形状（局部系：x 前、y 左，单位米）────────────────────────────────

/** 俯视为圆形的近似多边形。 */
function circleShape(radius: number, segments = 12): Vec3[] {
  return Array.from({ length: segments }, (_, i) => {
    const angle = (i / segments) * Math.PI * 2;
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle), z: 0 };
  });
}

/** 以局部点为圆心的圆形轮廓。 */
function circleAt(x: number, y: number, radius: number, segments = 10): Vec3[] {
  return circleShape(radius, segments).map((point) => ({
    x: point.x + x,
    y: point.y + y,
    z: 0,
  }));
}

const ICON_CAR: Vec3[] = [
  { x: -0.7, y: -0.38, z: 0 },
  { x: 0.55, y: -0.38, z: 0 },
  { x: 0.7, y: -0.22, z: 0 },
  { x: 0.7, y: 0.22, z: 0 },
  { x: 0.55, y: 0.38, z: 0 },
  { x: -0.7, y: 0.38, z: 0 },
];
const ICON_CAR_CABIN: Vec3[] = [
  { x: -0.3, y: -0.22, z: 0 },
  { x: 0.38, y: -0.22, z: 0 },
  { x: 0.5, y: 0, z: 0 },
  { x: 0.38, y: 0.22, z: 0 },
  { x: -0.3, y: 0.22, z: 0 },
];
const ICON_CAR_WHEELS: readonly Vec3[][] = [
  circleAt(-0.42, -0.42, 0.1),
  circleAt(-0.42, 0.42, 0.1),
  circleAt(0.45, -0.42, 0.1),
  circleAt(0.45, 0.42, 0.1),
];
const ICON_TRUCK_BODY: Vec3[] = [
  { x: -1.0, y: -0.4, z: 0 },
  { x: 0.35, y: -0.4, z: 0 },
  { x: 0.35, y: 0.4, z: 0 },
  { x: -1.0, y: 0.4, z: 0 },
];
const ICON_TRUCK_CAB: Vec3[] = [
  { x: 0.35, y: -0.4, z: 0 },
  { x: 0.88, y: -0.4, z: 0 },
  { x: 1.05, y: -0.22, z: 0 },
  { x: 1.05, y: 0.22, z: 0 },
  { x: 0.88, y: 0.4, z: 0 },
  { x: 0.35, y: 0.4, z: 0 },
];
const ICON_TRUCK_WHEELS: readonly Vec3[][] = [
  circleAt(-0.58, -0.44, 0.11),
  circleAt(-0.58, 0.44, 0.11),
  circleAt(0.65, -0.44, 0.11),
  circleAt(0.65, 0.44, 0.11),
];
const ICON_OBSTACLE: Vec3[] = [
  { x: -0.42, y: 0, z: 0 },
  { x: 0, y: -0.42, z: 0 },
  { x: 0.42, y: 0, z: 0 },
  { x: 0, y: 0.42, z: 0 },
];

type RadarIcon = {
  filledPolygons: readonly (readonly Vec3[])[];
  outlinePolygons: readonly (readonly Vec3[])[];
};

// 协议 type → 图标多边形组。可穿可越(1/2)画空心圆，其余实心；车辆细节用轮廓线补充。
// 行人（7）/摩托车（6）由 billboard 图标渲染（makeMeshResource），此处不产生多边形。
function iconForRadarType(type: number): RadarIcon {
  switch (type) {
    case 1:
    case 2:
      return { filledPolygons: [], outlinePolygons: [circleShape(0.3)] };
    case 3:
      return { filledPolygons: [ICON_OBSTACLE], outlinePolygons: [] };
    case 4:
      return {
        filledPolygons: [ICON_TRUCK_BODY, ICON_TRUCK_CAB],
        outlinePolygons: ICON_TRUCK_WHEELS,
      };
    case 5:
      return {
        filledPolygons: [ICON_CAR],
        outlinePolygons: [ICON_CAR_CABIN, ...ICON_CAR_WHEELS],
      };
    case 6:
    case 7:
      return { filledPolygons: [], outlinePolygons: [] };
    default:
      return { filledPolygons: [circleShape(0.26)], outlinePolygons: [] };
  }
}

// ── 感知尺寸外框（车/卡车）─────────────────────────────────────────────────

/** 以原点为中心、x 前 y 左的俯视矩形（单位米），用于真实尺寸外框。 */
function rectangleShape(length: number, width: number): Vec3[] {
  const halfLength = length / 2;
  const halfWidth = width / 2;
  return [
    { x: -halfLength, y: -halfWidth, z: 0 },
    { x: halfLength, y: -halfWidth, z: 0 },
    { x: halfLength, y: halfWidth, z: 0 },
    { x: -halfLength, y: halfWidth, z: 0 },
  ];
}

/** 协议上报的 target_length/target_width 是否可用（有限且不低于下限）。 */
function hasValidTargetSize(length: unknown, width: unknown): boolean {
  const l = Number(length);
  const w = Number(width);
  return (
    Number.isFinite(l) &&
    Number.isFinite(w) &&
    l >= MIN_VALID_TARGET_SIZE &&
    w >= MIN_VALID_TARGET_SIZE
  );
}

/** 车/卡车：用感知尺寸渲染半透明填充矩形 + 明线边框（LINE_STRIP 由 addIconMarkers 加边框）。 */
function sizedVehicleIcon(length: number, width: number): RadarIcon {
  const rect = rectangleShape(length, width);
  return { filledPolygons: [rect], outlinePolygons: [rect] };
}

/** 凸多边形 fan 三角剖分（每 3 个顶点一个三角形），用于实心填充。 */
function triangleFan(points: readonly Vec3[]): Vec3[] {
  const triangles: Vec3[] = [];
  for (let i = 1; i + 1 < points.length; i++) {
    triangles.push(points[0]!, points[i]!, points[i + 1]!);
  }
  return triangles;
}

/** 局部系多边形绕 yaw 旋转并平移到目标中心。 */
function placeShape(
  points: readonly Vec3[],
  cx: number,
  cy: number,
  yaw: number,
  z = ICON_Z,
): Vec3[] {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return points.map((p) => ({
    x: cx + p.x * cos - p.y * sin,
    y: cy + p.x * sin + p.y * cos,
    z,
  }));
}

/** 实心图标（TRIANGLE_LIST）与细节/可穿越轮廓（LINE_STRIP）的统一渲染入口。 */
function addIconMarkers(
  markers: Obj[],
  ns: string,
  idBase: number,
  header: Obj,
  icon: RadarIcon,
  x: number,
  y: number,
  yaw: number,
  color: Color,
): void {
  let subId = 0;
  for (const polygon of icon.filledPolygons) {
    const world = placeShape(polygon, x, y, yaw);
    markers.push(
      makeTriangleList(
        ns,
        idBase + subId,
        header,
        triangleFan(world),
        withAlpha(color, ICON_FILL_ALPHA),
      ),
    );
    subId++;
  }
  for (const polygon of icon.outlinePolygons) {
    // 细节轮廓略高于填充面，避免深度缓冲让车轮/车舱线条被实心车身遮住。
    const world = placeShape(polygon, x, y, yaw, ICON_Z + 0.01);
    markers.push(
      makeLineLoop(ns, idBase + subId, header, world, withAlpha(color, 1), ICON_OUTLINE_WIDTH),
    );
    subId++;
  }
}

/** 生成 4D 雷达 MarkerArray（已 normalize）。egoVelocity 为车体系自车速度
 * （velocity_in_vehicle，m/s，x 前正 y 左正）；未知传 { x: 0, y: 0 }。stamp 为
 * 统一取时结果（有效业务时间，否则回退播放轴），调用方经 getEffectiveEventTime 计算。 */
export function buildFrontFourDRadarMarkers(
  msg: unknown,
  egoVelocity: { x: number; y: number },
  stamp: ReturnType<typeof fromNanoSec>,
): Marker[] {
  const message = msg as Obj;
  const header = message.header as Obj | undefined;
  const frameId = normalizeVehicleFrameId(header);
  const markerHeader = makeHeader(frameId, stamp);
  const rawMarkers: Obj[] = [makeDeleteAll(frameId, stamp)];
  const observations = (message.radar_obs as Obj[] | undefined) ?? [];

  for (const observation of observations) {
    if (
      !isValidFourDRadarTargetId(observation.id) ||
      !hasActiveFourDRadarTrackStatus(observation.track_status)
    ) {
      continue;
    }

    const id = Number(observation.id);
    // 雷达坐标已按 vehicle 车体系提供，直接使用，不再叠加固定外参偏移。
    const x = firstFiniteNumber(observation.lon_center, observation.long_pos);
    const y = firstFiniteNumber(observation.lat_center, observation.lat_pos);
    const yaw = (finiteNumber(observation.yaw) * Math.PI) / 180;
    const type = finiteNumber(observation.type);
    // 绝对速度 = 雷达相对速度 + 自车速度（车体系纵向 x / 横向 y 分量）。
    const longitudinalVelocity = finiteNumber(observation.long_vel) + egoVelocity.x;
    const lateralVelocity = finiteNumber(observation.lat_vel) + egoVelocity.y;
    const absoluteSpeed = Math.hypot(longitudinalVelocity, lateralVelocity);

    // 静止目标红色、运动目标黄色。
    const isStatic = absoluteSpeed <= STATIC_SPEED_THRESHOLD;
    const baseColor = isStatic ? FOUR_D_RADAR_STATIC_COLOR : FOUR_D_RADAR_MOVING_COLOR;

    // 类别图标：实心（TRIANGLE_LIST）加轮廓细节，或可穿可越空心（LINE_STRIP）。
    // 车/卡车（type 5/4）优先用感知上报长宽渲染真实尺寸外框，尺寸无效时回退固定矢量图标。
    // 每目标最多 6 个部件，使用固定步长确保同 namespace 下 id 不冲突。
    const typeLength = finiteNumber(observation.target_length);
    const typeWidth = finiteNumber(observation.target_width);
    const useSizedBox = (type === 4 || type === 5) && hasValidTargetSize(typeLength, typeWidth);
    const icon = useSizedBox ? sizedVehicleIcon(typeLength, typeWidth) : iconForRadarType(type);
    // 感知尺寸外框按目标实际半长把速度箭头起点放到车头/车尾，避免箭头压在目标中间；
    // 固定小图标半长为 0，箭头仍从中心出发。
    const iconHalfLength = useSizedBox ? typeLength / 2 : 0;
    if (type === 6 || type === 7) {
      // 行人（7）/摩托车（6）用 PNG 图标以 MESH_RESOURCE#billboard 渲染，
      // scale 按 CSS 像素解释、屏幕尺寸恒定。
      const iconUrl = type === 7 ? iconPedestrian : iconMotorcycle;
      rawMarkers.push(
        makeMeshResource(
          "four_d_radar/icon",
          id * 8,
          markerHeader,
          x,
          y,
          ICON_Z,
          yaw,
          {
            x: BILLBOARD_ICON_HEIGHT,
            y: BILLBOARD_ICON_HEIGHT,
            z: BILLBOARD_ICON_HEIGHT,
          },
          `${iconUrl}#billboard`,
        ),
      );
    } else {
      addIconMarkers(
        rawMarkers,
        "four_d_radar/icon",
        id * 8,
        markerHeader,
        icon,
        x,
        y,
        yaw,
        baseColor,
      );
    }

    // 目标信息标签：4D_ID_类型_横向距离_纵向距离（横向＝lat 左正右负、纵向＝lon 前正）。
    // 文本左边缘随相机方向放在图标的屏幕右侧；不受目标 yaw 或俯视相机旋转影响。
    const labelText = `4D_${id}_${getRadarTypeName(type)}_${y.toFixed(1)}_${x.toFixed(1)}`;
    rawMarkers.push(
      makeText(
        "four_d_radar/label",
        id,
        markerHeader,
        x,
        y,
        LABEL_Z,
        labelText,
        FOUR_D_RADAR_LABEL_COLOR,
        LABEL_FONT_SIZE,
        false,
        true,
      ),
    );

    // 速度箭头：仅运动目标显示（用绝对速度），颜色保留速度渐变。
    if (absoluteSpeed > STATIC_SPEED_THRESHOLD) {
      const velocityScale = Math.min(1, 4 / absoluteSpeed);
      // 车头方向（车身纵向 yaw）。绝对速度沿车头的分量决定箭头在车头（前进）还是
      // 车尾（倒退）出发，避免大尺寸外框上箭头压在目标中间。
      const forwardX = Math.cos(yaw);
      const forwardY = Math.sin(yaw);
      const alongHeading = longitudinalVelocity * forwardX + lateralVelocity * forwardY;
      const side = alongHeading >= 0 ? 1 : -1;
      const startX = x + side * forwardX * iconHalfLength;
      const startY = y + side * forwardY * iconHalfLength;
      rawMarkers.push(
        makeArrow(
          "four_d_radar/velocity",
          id,
          markerHeader,
          { x: startX, y: startY, z: ICON_Z + 0.1 },
          {
            x: startX + longitudinalVelocity * velocityScale,
            y: startY + lateralVelocity * velocityScale,
            z: ICON_Z + 0.1,
          },
          speedToTrajectoryColor(absoluteSpeed),
          0.06,
          0.14,
          0.2,
        ),
      );
    }
  }

  // Always publish DELETEALL, even when every slot is invalid, to remove tracks
  // from the preceding message that have disappeared in the current frame.
  return rawMarkers.map((marker) => normalizeMarker(marker));
}

export class FrontFourDRadar extends SceneExtension {
  public static extensionId = "foxglove.FrontFourDRadar";

  #latestMessage: CachedRadarMessage | undefined;
  /** 自车速度（车体系，m/s）；localization 消息缺失前为 undefined（按 0 处理）。 */
  #egoVelocity: { x: number; y: number } | undefined;
  #clearedForTimeout = false;
  #boardMode: BoardMode;

  public constructor(renderer: IRenderer, name: string = FrontFourDRadar.extensionId) {
    super(name, renderer);
    this.#boardMode = renderer.boardMode;
  }

  public override getSubscriptions(): readonly AnyRendererSubscription[] {
    return [
      {
        type: "schema",
        schemaNames: new Set([FRONT_4D_RADAR_SCHEMA]),
        subscription: {
          handler: this.#handleRadar,
          shouldSubscribe: (topic) =>
            topic === resolveBoardTopic(FRONT_4D_RADAR_TOPIC, this.renderer.boardMode),
        },
      },
      {
        type: "schema",
        schemaNames: EGO_LOCALIZATION_SCHEMAS,
        subscription: {
          handler: this.#handleLocalizationOutput,
          shouldSubscribe: (topic) =>
            topic === resolveBoardTopic(EGO_LOCALIZATION_TOPIC, this.renderer.boardMode),
        },
      },
    ];
  }

  public override removeAllRenderables(): void {
    if (this.#boardMode !== this.renderer.boardMode) {
      this.#latestMessage = undefined;
      this.#egoVelocity = undefined;
      this.#boardMode = this.renderer.boardMode;
    }
    this.#clearedForTimeout = false;
    super.removeAllRenderables();
  }

  public override startFrame(currentTime: bigint): void {
    const latest = this.#latestMessage;
    if (
      latest &&
      currentTime >= latest.receiveTime &&
      currentTime - latest.receiveTime > FRONT_4D_RADAR_TIMEOUT_NS &&
      !this.#clearedForTimeout
    ) {
      this.#publish(
        latest.receiveTime,
        buildFrontFourDRadarMarkers(
          { header: { frame_id: VEHICLE_FRAME_ID } },
          this.#egoVelocity ?? { x: 0, y: 0 },
          fromNanoSec(latest.receiveTime),
        ),
      );
      this.#clearedForTimeout = true;
    }
  }

  #handleRadar = (event: MessageEvent): void => {
    if (event.topic !== resolveBoardTopic(FRONT_4D_RADAR_TOPIC, this.renderer.boardMode)) {
      return;
    }
    const receiveTime = toNanoSec(event.receiveTime);
    this.#latestMessage = { message: event.message as Obj, receiveTime };
    this.#clearedForTimeout = false;
    this.#publish(
      receiveTime,
      buildFrontFourDRadarMarkers(
        event.message,
        this.#egoVelocity ?? { x: 0, y: 0 },
        getEffectiveEventTime(event),
      ),
    );
  };

  /** /localization/output → 自车速度：取 local_localize_result.velocity_in_vehicle。 */
  #handleLocalizationOutput = (event: MessageEvent): void => {
    if (event.topic !== resolveBoardTopic(EGO_LOCALIZATION_TOPIC, this.renderer.boardMode)) {
      return;
    }
    const result = (event.message as Obj).local_localize_result as Obj | undefined;
    const velocity = result?.velocity_in_vehicle as Obj | undefined;
    const x = Number(velocity?.x);
    const y = Number(velocity?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    this.#egoVelocity = { x, y };
  };

  #publish(receiveTime: bigint, markers: Marker[]): void {
    const markerExtension = this.renderer.sceneExtensions.get(Markers.extensionId);
    if (!(markerExtension instanceof Markers)) {
      return;
    }
    markerExtension.addMarkerArray(FRONT_4D_RADAR_TOPIC, markers, receiveTime);
  }
}
