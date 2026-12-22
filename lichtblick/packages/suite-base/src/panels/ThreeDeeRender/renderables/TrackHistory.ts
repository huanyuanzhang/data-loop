// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// 自车历史轨迹（白色球形点）+ 领航车历史轨迹（红色球形点）
// 对齐 C++ planning_debug_tool PublishTrackMarker()

import { fromNanoSec, toNanoSec } from "@lichtblick/rostime";
import { MessageEvent } from "@lichtblick/suite";

import { TRACK_EGO_COLOR, TRACK_LEAD_COLOR } from "../../../messageConverters/colors";
import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { SceneExtension } from "../SceneExtension";
import { resolveBoardTopic } from "../boardTopics";
import { Marker, MarkerAction, MarkerType } from "../ros";
import { Markers } from "./Markers";

const TRACK_HISTORY_TOPIC = "track_history";
const EGO_LOCALIZATION_TOPIC = "/localization/output";
const LEAD_VEHICLES_TOPIC = "/perception/em/predictionleadervehicle";
const PSC_STATE_TOPIC = "/psc/state_output";
const MAX_HISTORY_DISTANCE = 50;
const MIN_DISTANCE = 0.5;
const TRACK_HEIGHT = 1.5;
// World-space spheres retain their diameter in both perspective and orthographic views.
// PointsMaterial treats this value as pixels in orthographic views, hiding the trail.
const TRACK_POINT_SIZE = 0.3;
const ZERO_TIME = fromNanoSec(0n);
const PSC_STATE_OUTPUT_SCHEMAS = new Set(["platoon_control_msgs.msg.PlatoonState"]);

type PoseRecord = {
  x: number;
  y: number;
  z: number;
  stampNs: bigint;
};

type LeadVehicleMessageLike = {
  prediction_lead_vehicle?: unknown;
  local_localize_state?: {
    x?: unknown;
    y?: unknown;
    theta?: unknown;
  } | null;
};

type PscStateMessageLike = {
  self_state?: { vehicle_pos?: unknown };
};

const LOCALIZE_OUTPUT_SCHEMAS = new Set([
  "localization_msgs/LocalizeOutput",
  "localization_msgs/msg/LocalizeOutput",
  "localization_msgs.msg.LocalizeOutput",
  "ros.localization_msgs.LocalizeOutput",
]);
const PREDICTION_LEAD_VEHICLES_SCHEMAS = new Set(["perception_em_msgs.msg.PredictionLeadVehicles"]);

export class TrackHistory extends SceneExtension {
  public static extensionId = "foxglove.TrackHistory";

  #egoPoseHistory: PoseRecord[] = [];
  #leadVehiclePoseHistory: PoseRecord[] = [];
  #leadVehicleId: number | undefined;
  #vehiclePosition: number | undefined;
  #hasPendingPublish = false;
  #leadMarkerVisible = false;
  #vehX = 0;
  #vehY = 0;
  #vehTheta = 0;

  public constructor(renderer: IRenderer, name: string = TrackHistory.extensionId) {
    super(name, renderer);
  }

  public override getSubscriptions(): readonly AnyRendererSubscription[] {
    return [
      {
        type: "schema",
        schemaNames: LOCALIZE_OUTPUT_SCHEMAS,
        subscription: {
          handler: this.#handleLocalizeOutput,
          shouldSubscribe: (topic) =>
            topic === resolveBoardTopic(EGO_LOCALIZATION_TOPIC, this.renderer.boardMode),
        },
      },
      {
        type: "schema",
        schemaNames: PREDICTION_LEAD_VEHICLES_SCHEMAS,
        subscription: {
          handler: this.#handleLeadVehicles,
          shouldSubscribe: (topic) =>
            topic === resolveBoardTopic(LEAD_VEHICLES_TOPIC, this.renderer.boardMode),
        },
      },
      {
        type: "schema",
        schemaNames: PSC_STATE_OUTPUT_SCHEMAS,
        subscription: {
          handler: this.#handlePscState,
          shouldSubscribe: (topic) => topic === PSC_STATE_TOPIC,
        },
      },
    ];
  }

  public override removeAllRenderables(): void {
    this.#egoPoseHistory = [];
    this.#leadVehiclePoseHistory = [];
    this.#leadVehicleId = undefined;
    this.#vehiclePosition = undefined;
    this.#hasPendingPublish = false;
    this.#leadMarkerVisible = false;
    super.removeAllRenderables();
  }

  public override startFrame(): void {
    if (this.#hasPendingPublish) {
      this.#publishTrackMarkers(this.renderer.currentTime);
      this.#hasPendingPublish = false;
    }
  }

  #handleLocalizeOutput = (messageEvent: MessageEvent): void => {
    if (messageEvent.topic !== resolveBoardTopic(EGO_LOCALIZATION_TOPIC, this.renderer.boardMode)) {
      return;
    }

    const m = messageEvent.message as Record<string, unknown>;
    const localResult = (m.local_localize_result as Record<string, unknown> | undefined) ?? {};
    const pos = (localResult.position as Record<string, number> | undefined) ?? {};
    const euler = (localResult.euler_ypr as Record<string, number> | undefined) ?? {};
    const x = pos.x ?? 0;
    const y = pos.y ?? 0;
    const z = pos.z ?? 0;
    const yaw = euler.x ?? 0;

    this.#vehX = x;
    this.#vehY = y;
    this.#vehTheta = yaw;
    const stampNs = toNanoSec(messageEvent.receiveTime);
    this.#addEgoPose(x, y, z, stampNs);
    this.#hasPendingPublish = true;
  };

  #handleLeadVehicles = (messageEvent: MessageEvent): void => {
    if (messageEvent.topic !== resolveBoardTopic(LEAD_VEHICLES_TOPIC, this.renderer.boardMode)) {
      return;
    }

    const m = messageEvent.message as LeadVehicleMessageLike;
    const leadVehicles = Array.isArray(m.prediction_lead_vehicle)
      ? (m.prediction_lead_vehicle as Record<string, unknown>[])
      : [];
    const stampNs = toNanoSec(messageEvent.receiveTime);

    // Keep the same single-lead selection rule as planning_debug_tool.cpp.
    // Collecting every entry merges different vehicles into one history and renders parallel paths.
    const expectedId =
      this.#vehiclePosition != undefined ? 99990 + this.#vehiclePosition - 1 : undefined;
    const leadVeh = leadVehicles.find((vehicle) => Number(vehicle.id) === expectedId);
    if (!leadVeh) {
      this.#clearLeadVehicleHistory();
      return;
    }

    const leadVehicleId = Number(leadVeh.id);
    if (leadVehicleId !== this.#leadVehicleId) {
      this.#leadVehiclePoseHistory = [];
      this.#leadVehicleId = leadVehicleId;
    }

    // Use the localization snapshot carried with this lead-vehicle message.
    // Using the latest localization message applies a pose from a different timestamp,
    // which shifts the accumulated path whenever the two streams are not synchronized.
    const pose = m.local_localize_state;
    const poseX = Number(pose?.x);
    const poseY = Number(pose?.y);
    const poseTheta = Number(pose?.theta);
    const sourceVehX = Number.isFinite(poseX) ? poseX : this.#vehX;
    const sourceVehY = Number.isFinite(poseY) ? poseY : this.#vehY;
    const sourceVehTheta = Number.isFinite(poseTheta) ? poseTheta : this.#vehTheta;
    const cos = Math.cos(sourceVehTheta);
    const sin = Math.sin(sourceVehTheta);
    const predObs = (leadVeh.prediction_obstacle as Record<string, unknown> | undefined) ?? {};
    const trajectories = Array.isArray(predObs.prediction_trajectory)
      ? (predObs.prediction_trajectory as Record<string, unknown>[])
      : [];
    const trajectory = Array.isArray(trajectories[0]?.trajectory)
      ? (trajectories[0]!.trajectory as Record<string, unknown>[])
      : [];
    const pathPoint = trajectory[0]?.path_point as Record<string, unknown> | undefined;
    if (!pathPoint) {
      return;
    }

    // C++ HandlePoseHistory uses the first predicted path point, rather than
    // perception_obstacle.position, as the lead vehicle's history sample.
    const pathX = Number(pathPoint.x);
    const pathY = Number(pathPoint.y);
    const pathZ = Number(pathPoint.z);
    const pathTheta = Number(pathPoint.theta);
    if (![pathX, pathY, pathTheta].every(Number.isFinite)) {
      return;
    }

    let localX = sourceVehX + pathX * cos - pathY * sin;
    let localY = sourceVehY + pathX * sin + pathY * cos;
    const localTheta = Math.atan2(
      Math.sin(pathTheta + sourceVehTheta),
      Math.cos(pathTheta + sourceVehTheta),
    );

    const perceptionObs =
      (predObs.perception_obstacle as Record<string, unknown> | undefined) ?? {};
    const messageSource = Number(perceptionObs.message_source);
    const obstacleId = Number(perceptionObs.id);
    const v2vConfig = (leadVeh.pred_v2v_hmi_veh_conf as Record<string, unknown> | undefined) ?? {};
    if (
      (messageSource === 2 || (messageSource === 1 && obstacleId === 0)) &&
      v2vConfig.towing !== 2
    ) {
      localX += 2.535 * Math.cos(localTheta);
      localY += 2.535 * Math.sin(localTheta);
    }

    this.#addLeadVehiclePose(localX, localY, Number.isFinite(pathZ) ? pathZ : 0, stampNs);
    this.#hasPendingPublish = true;
  };

  #handlePscState = (messageEvent: MessageEvent): void => {
    if (messageEvent.topic !== PSC_STATE_TOPIC) {
      return;
    }

    const message = messageEvent.message as PscStateMessageLike;
    const vehiclePosition = Number(message.self_state?.vehicle_pos);
    const nextVehiclePosition =
      Number.isFinite(vehiclePosition) && vehiclePosition > 0 ? vehiclePosition : undefined;
    if (nextVehiclePosition !== this.#vehiclePosition) {
      this.#vehiclePosition = nextVehiclePosition;
      this.#clearLeadVehicleHistory();
    }
  };

  #addEgoPose(x: number, y: number, z: number, stampNs: bigint): void {
    const last = this.#egoPoseHistory[this.#egoPoseHistory.length - 1];
    const ds = last != undefined ? Math.hypot(x - last.x, y - last.y) : 0;

    if (this.#egoPoseHistory.length === 0 || ds > MIN_DISTANCE - 1e-10) {
      this.#egoPoseHistory.push({ x, y, z, stampNs });
      trimHistoryToDistance(this.#egoPoseHistory, MAX_HISTORY_DISTANCE);
    }
  }

  #addLeadVehiclePose(x: number, y: number, z: number, stampNs: bigint): void {
    const last = this.#leadVehiclePoseHistory[this.#leadVehiclePoseHistory.length - 1];
    const ds = last != undefined ? Math.hypot(x - last.x, y - last.y) : 0;
    if (this.#leadVehiclePoseHistory.length === 0 || ds > MIN_DISTANCE - 1e-10) {
      this.#leadVehiclePoseHistory.push({ x, y, z, stampNs });
      trimHistoryToDistance(this.#leadVehiclePoseHistory, MAX_HISTORY_DISTANCE);
    }
  }

  #clearLeadVehicleHistory(): void {
    const hadHistory = this.#leadVehiclePoseHistory.length > 0 || this.#leadMarkerVisible;
    this.#leadVehiclePoseHistory = [];
    this.#leadVehicleId = undefined;
    this.#hasPendingPublish ||= hadHistory;
  }

  #publishTrackMarkers(currentTime: bigint): void {
    const markers = this.renderer.sceneExtensions.get(Markers.extensionId);
    if (!(markers instanceof Markers)) {
      return;
    }

    const vehX = this.#vehX;
    const vehY = this.#vehY;
    const vehTheta = this.#vehTheta;

    const receiveTime = currentTime;
    const stamp = fromNanoSec(receiveTime);
    const frameId = "vehicle";
    const markerList: Marker[] = [];

    const cos = Math.cos(vehTheta);
    const sin = Math.sin(vehTheta);

    if (this.#egoPoseHistory.length > 0) {
      markerList.push({
        header: { frame_id: frameId, stamp },
        ns: "ego_vehicle_path",
        id: 1,
        type: MarkerType.SPHERE_LIST,
        action: MarkerAction.ADD,
        pose: {
          position: { x: 0, y: 0, z: 0 },
          orientation: { x: 0, y: 0, z: 0, w: 1 },
        },
        scale: { x: TRACK_POINT_SIZE, y: TRACK_POINT_SIZE, z: TRACK_POINT_SIZE },
        color: TRACK_EGO_COLOR,
        points: this.#egoPoseHistory.map((p) => {
          const dx = p.x - vehX;
          const dy = p.y - vehY;
          return {
            x: dx * cos + dy * sin,
            y: dy * cos - dx * sin,
            z: TRACK_HEIGHT,
          };
        }),
        colors: [],
        lifetime: ZERO_TIME,
        frame_locked: false,
        text: "",
        mesh_resource: "",
        mesh_use_embedded_materials: false,
      });
    }

    if (this.#leadVehiclePoseHistory.length > 0) {
      markerList.push({
        header: { frame_id: frameId, stamp },
        ns: "lead_vehicle_path",
        id: 2,
        type: MarkerType.SPHERE_LIST,
        action: MarkerAction.ADD,
        pose: {
          position: { x: 0, y: 0, z: 0 },
          orientation: { x: 0, y: 0, z: 0, w: 1 },
        },
        scale: { x: TRACK_POINT_SIZE, y: TRACK_POINT_SIZE, z: TRACK_POINT_SIZE },
        color: TRACK_LEAD_COLOR,
        points: this.#leadVehiclePoseHistory.map((p) => {
          const dx = p.x - vehX;
          const dy = p.y - vehY;
          return {
            x: dx * cos + dy * sin,
            y: dy * cos - dx * sin,
            z: TRACK_HEIGHT,
          };
        }),
        colors: [],
        lifetime: ZERO_TIME,
        frame_locked: false,
        text: "",
        mesh_resource: "",
        mesh_use_embedded_materials: false,
      });
      this.#leadMarkerVisible = true;
    } else if (this.#leadMarkerVisible) {
      markerList.push(makeDeleteMarker(stamp, frameId, "lead_vehicle_path", 2));
      this.#leadMarkerVisible = false;
    }

    markers.addMarkerArray(TRACK_HISTORY_TOPIC, markerList, receiveTime);
  }
}

function trimHistoryToDistance(history: PoseRecord[], maxDistance: number): void {
  let retainedDistance = 0;
  let firstRetainedIndex = history.length - 1;

  while (firstRetainedIndex > 0) {
    const current = history[firstRetainedIndex]!;
    const previous = history[firstRetainedIndex - 1]!;
    const segmentDistance = Math.hypot(current.x - previous.x, current.y - previous.y);
    if (retainedDistance + segmentDistance > maxDistance) {
      break;
    }
    retainedDistance += segmentDistance;
    firstRetainedIndex--;
  }

  if (firstRetainedIndex > 0) {
    history.splice(0, firstRetainedIndex);
  }
}

function makeDeleteMarker(
  stamp: ReturnType<typeof fromNanoSec>,
  frameId: string,
  ns: string,
  id: number,
): Marker {
  return {
    header: { frame_id: frameId, stamp },
    ns,
    id,
    type: MarkerType.ARROW,
    action: MarkerAction.DELETE,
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
