// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { fromNanoSec, toNanoSec } from "@lichtblick/rostime";
import { MessageEvent } from "@lichtblick/suite";
import { timePolicy } from "@lichtblick/suite-base/util/timePolicy";

import { EGO_TRACTOR_COLOR, EGO_TRAILER_COLOR } from "../../../messageConverters/colors";
import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { SceneExtension } from "../SceneExtension";
import { Marker, MarkerAction, MarkerType } from "../ros";
import { Markers } from "./Markers";

const EGO_MODEL_TOPIC = "ego_model";
const TRAILER_DETECTION_TOPIC = "/perception/em/inner/lidar_trailer_detection";
const VEHICLE_CONFIG_TOPIC = "/hmi/vehicle_config";
const VEHICLE_FRAME_ID = "vehicle";
const ZERO_TIME = fromNanoSec(0n);

const TRACTOR_LENGTH_METERS = 7.975;
const TRACTOR_WIDTH_METERS = 2.55;
const TRACTOR_HEIGHT_METERS = 3.95;
const TRACTOR_CENTER_X_METERS = 2.5335;

const TRAILER_LENGTH_METERS = 12.92;
const TRAILER_WIDTH_METERS = 2.55;
const TRAILER_HEIGHT_METERS = 3.5;
const TRAILER_PIVOT_X_METERS = -0.303;
const TRAILER_CENTER_ARM_METERS = 5.607;
const TRAILER_FRONT_TO_PIVOT_METERS = TRAILER_LENGTH_METERS / 2 - TRAILER_CENTER_ARM_METERS;
const TRACTOR_FRONT_EDGE_TO_CENTER_METERS = TRACTOR_LENGTH_METERS / 2;
const TRACTOR_REAR_AXLE_TO_CENTER_METERS = TRACTOR_CENTER_X_METERS;
const TRACTOR_REAR_AXLE_TO_HITCH_METERS = 0.3;
const MIN_TRAILER_LENGTH_METERS = 0.1;
const TOWING_JOINED = 1;

const TRACTOR_COLOR = EGO_TRACTOR_COLOR;
const TRAILER_COLOR = EGO_TRAILER_COLOR;

type TrailerDetectionLike = {
  angle?: number;
  valid?: boolean;
};

type VehicleConfigLike = {
  towing?: number;
  vehicle_length?: number;
};

type ActiveTrailerState = {
  angle: number;
  receiveTime: bigint;
};

type ActiveVehicleConfig = {
  towing: number;
  vehicleLength: number;
  receiveTime: bigint;
};

export class EgoVehicles extends SceneExtension {
  public static extensionId = "foxglove.EgoVehicles";

  #latestTrailerDetection:
    | {
        angle: number;
        receiveTime: bigint;
        valid: boolean;
      }
    | undefined;

  #latestVehicleConfig: ActiveVehicleConfig | undefined;

  #lastPublishedSignature: string | undefined;

  public constructor(renderer: IRenderer, name: string = EgoVehicles.extensionId) {
    super(name, renderer);
  }

  public override getSubscriptions(): readonly AnyRendererSubscription[] {
    return [
      {
        type: "topic",
        topicName: TRAILER_DETECTION_TOPIC,
        subscription: {
          handler: this.#handleTrailerDetection,
          shouldSubscribe: () => true,
        },
      },
      {
        type: "topic",
        topicName: VEHICLE_CONFIG_TOPIC,
        subscription: {
          handler: this.#handleVehicleConfig,
          shouldSubscribe: () => true,
        },
      },
    ];
  }

  public override removeAllRenderables(): void {
    this.#latestTrailerDetection = undefined;
    this.#latestVehicleConfig = undefined;
    this.#lastPublishedSignature = undefined;
  }

  public override startFrame(): void {
    this.#publishDerivedMarkers(this.renderer.currentTime);
  }

  #handleTrailerDetection = (messageEvent: MessageEvent): void => {
    const message = messageEvent.message as TrailerDetectionLike;
    const angle =
      typeof message.angle === "number" && Number.isFinite(message.angle) ? message.angle : 0;
    this.#latestTrailerDetection = {
      angle,
      receiveTime: toNanoSec(messageEvent.receiveTime),
      valid: message.valid === true,
    };
  };

  #handleVehicleConfig = (messageEvent: MessageEvent): void => {
    const message = messageEvent.message as VehicleConfigLike;
    const towing = Number(message.towing);
    const vehicleLength = Number(message.vehicle_length);
    if (!Number.isFinite(towing) || !Number.isFinite(vehicleLength) || vehicleLength <= 0) {
      return;
    }
    this.#latestVehicleConfig = {
      towing,
      vehicleLength,
      receiveTime: toNanoSec(messageEvent.receiveTime),
    };
  };

  #getActiveTrailer(currentTime: bigint): ActiveTrailerState | undefined {
    const trailer = this.#latestTrailerDetection;
    if (trailer?.valid !== true) {
      return;
    }

    if (
      currentTime < trailer.receiveTime ||
      currentTime - trailer.receiveTime > timePolicy.leadVehicle.trailerTtl.durationNs
    ) {
      return;
    }

    return { angle: trailer.angle, receiveTime: trailer.receiveTime };
  }

  #getActiveVehicleConfig(currentTime: bigint): ActiveVehicleConfig | undefined {
    const config = this.#latestVehicleConfig;
    return config != undefined && config.receiveTime <= currentTime ? config : undefined;
  }

  #publishDerivedMarkers(currentTime: bigint): void {
    const markers = this.renderer.sceneExtensions.get(Markers.extensionId);
    if (!(markers instanceof Markers)) {
      return;
    }

    const trailer = this.#getActiveTrailer(currentTime);
    const vehicleConfig = this.#getActiveVehicleConfig(currentTime);
    const vehicleConfigSignature = vehicleConfig
      ? `${vehicleConfig.receiveTime}:${vehicleConfig.towing}:${vehicleConfig.vehicleLength}`
      : "legacy";
    const signature =
      trailer != undefined
        ? `trailer:${trailer.receiveTime}:${trailer.angle.toFixed(6)}:${vehicleConfigSignature}`
        : `tractor:${vehicleConfigSignature}`;
    if (signature === this.#lastPublishedSignature) {
      const topicMarkers = markers.renderables.get(EGO_MODEL_TOPIC);
      if (topicMarkers) {
        topicMarkers.userData.receiveTime = currentTime;
      }
      return;
    }

    const receiveTime = trailer?.receiveTime ?? vehicleConfig?.receiveTime ?? currentTime;
    markers.addMarkerArray(
      EGO_MODEL_TOPIC,
      buildEgoModelMarkers(receiveTime, trailer?.angle, vehicleConfig),
      receiveTime,
    );
    this.#lastPublishedSignature = signature;
  }
}

export function buildEgoModelMarkers(
  receiveTime: bigint,
  trailerAngle: number | undefined,
  vehicleConfig?: Pick<ActiveVehicleConfig, "towing" | "vehicleLength">,
): Marker[] {
  const stamp = fromNanoSec(receiveTime);
  const markers: Marker[] = [makeDeleteAllMarker(stamp), makeTractorMarker(stamp)];

  const trailerLength = vehicleConfig
    ? vehicleConfig.vehicleLength -
      (TRACTOR_FRONT_EDGE_TO_CENTER_METERS +
        TRACTOR_REAR_AXLE_TO_CENTER_METERS +
        TRACTOR_REAR_AXLE_TO_HITCH_METERS)
    : TRAILER_LENGTH_METERS;
  // HMI is the authoritative signal when available, while a valid trailer
  // detection remains a compatibility fallback for recordings without a
  // joined HMI config. Either source is sufficient to display the trailer;
  // the detection angle only controls its pose.
  const hasTrailer = vehicleConfig?.towing === TOWING_JOINED || trailerAngle != undefined;
  if (hasTrailer && trailerLength > MIN_TRAILER_LENGTH_METERS) {
    markers.push(makeTrailerMarker(stamp, trailerAngle ?? 0, trailerLength));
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
    frame_locked: true,
    points: [],
    colors: [],
    text: "",
    mesh_resource: "",
    mesh_use_embedded_materials: false,
  };
}

function makeTractorMarker(stamp: ReturnType<typeof fromNanoSec>): Marker {
  return {
    header: { frame_id: VEHICLE_FRAME_ID, stamp },
    ns: "tractor",
    id: 1,
    type: MarkerType.CUBE,
    action: MarkerAction.ADD,
    pose: {
      // Marker CUBE positions are centers; lift by half-height so the base is on z=0.
      position: { x: TRACTOR_CENTER_X_METERS, y: 0, z: TRACTOR_HEIGHT_METERS / 2 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
    scale: {
      x: TRACTOR_LENGTH_METERS,
      y: TRACTOR_WIDTH_METERS,
      z: TRACTOR_HEIGHT_METERS,
    },
    color: TRACTOR_COLOR,
    lifetime: ZERO_TIME,
    frame_locked: true,
    points: [],
    colors: [],
    text: "",
    mesh_resource: "",
    mesh_use_embedded_materials: false,
  };
}

function makeTrailerMarker(
  stamp: ReturnType<typeof fromNanoSec>,
  angle: number,
  trailerLength: number,
): Marker {
  const centerArm = trailerLength / 2 - TRAILER_FRONT_TO_PIVOT_METERS;
  return {
    header: { frame_id: VEHICLE_FRAME_ID, stamp },
    ns: "trailer",
    id: 2,
    type: MarkerType.CUBE,
    action: MarkerAction.ADD,
    pose: {
      position: {
        x: TRAILER_PIVOT_X_METERS - centerArm * Math.cos(angle),
        y: -centerArm * Math.sin(angle),
        z: TRAILER_HEIGHT_METERS / 2,
      },
      orientation: {
        x: 0,
        y: 0,
        z: Math.sin(angle / 2),
        w: Math.cos(angle / 2),
      },
    },
    scale: {
      x: trailerLength,
      y: TRAILER_WIDTH_METERS,
      z: TRAILER_HEIGHT_METERS,
    },
    color: TRAILER_COLOR,
    lifetime: ZERO_TIME,
    frame_locked: true,
    points: [],
    colors: [],
    text: "",
    mesh_resource: "",
    mesh_use_embedded_materials: false,
  };
}
