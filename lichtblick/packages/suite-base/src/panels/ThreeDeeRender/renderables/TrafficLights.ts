// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { fromNanoSec, toNanoSec } from "@lichtblick/rostime";
import { MessageEvent } from "@lichtblick/suite";

import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { SceneExtension } from "../SceneExtension";
import { resolveBoardTopic, type BoardMode } from "../boardTopics";
import { Marker, MarkerAction, MarkerType } from "../ros";
import { Markers } from "./Markers";
import { TrafficControlAnchors } from "./TrafficControlAnchors";
import {
  findTrafficLightForAnchor,
  getLocalizationLaneId,
  LocalizationMessageLike,
  TrafficControlAnchor,
  TrafficLightsMessageLike,
} from "./TrafficControlShared";

const TOPIC_NAME = "traffic_light_state";
const LOCALIZATION_TOPIC = "/localization/output";
const LOCALIZATION_SCHEMAS = new Set([
  "localization_msgs/LocalizeOutput",
  "localization_msgs/msg/LocalizeOutput",
  "localization_msgs.msg.LocalizeOutput",
  "ros.localization_msgs.LocalizeOutput",
]);
const TRAFFIC_LIGHTS_TOPIC = "/perception/nn/tlr";
const VEHICLE_FRAME_ID = "vehicle";
const ZERO_TIME = fromNanoSec(0n);

type TrafficLightVisual = {
  laneId: number;
  x: number;
  y: number;
  heading: number;
  label: string;
  color: { r: number; g: number; b: number; a: number };
};

export class TrafficLights extends SceneExtension {
  public static extensionId = "foxglove.TrafficLights";

  #latestLocalization:
    | {
        message: LocalizationMessageLike;
        receiveTime: bigint;
      }
    | undefined;

  #latestTrafficLights:
    | {
        message: TrafficLightsMessageLike;
        receiveTime: bigint;
      }
    | undefined;

  #lastPublishedSignature: string | undefined;
  #boardMode: BoardMode;

  public constructor(renderer: IRenderer, name: string = TrafficLights.extensionId) {
    super(name, renderer);
    this.#boardMode = renderer.boardMode;
  }

  public override getSubscriptions(): readonly AnyRendererSubscription[] {
    return [
      {
        type: "schema",
        schemaNames: LOCALIZATION_SCHEMAS,
        subscription: {
          handler: this.#handleLocalization,
          shouldSubscribe: (topic) =>
            topic === resolveBoardTopic(LOCALIZATION_TOPIC, this.renderer.boardMode),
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
    ];
  }

  public override removeAllRenderables(): void {
    if (this.#boardMode !== this.renderer.boardMode) {
      this.#boardMode = this.renderer.boardMode;
      this.#latestLocalization = undefined;
      this.#latestTrafficLights = undefined;
    }
    // Preserve input state across seek-driven global clears. Effective caches
    // are filtered against currentTime before rebuilding, so backward seeks do
    // not render future localization or light state.
    this.#lastPublishedSignature = undefined;
  }

  public override startFrame(): void {
    this.#publishDerivedMarkers(this.renderer.currentTime);
  }

  #handleLocalization = (messageEvent: MessageEvent): void => {
    if (messageEvent.topic !== resolveBoardTopic(LOCALIZATION_TOPIC, this.renderer.boardMode)) {
      return;
    }
    this.#latestLocalization = {
      message: messageEvent.message as LocalizationMessageLike,
      receiveTime: toNanoSec(messageEvent.receiveTime),
    };
  };

  #handleTrafficLights = (messageEvent: MessageEvent): void => {
    this.#latestTrafficLights = {
      message: messageEvent.message as TrafficLightsMessageLike,
      receiveTime: toNanoSec(messageEvent.receiveTime),
    };
  };

  #publishDerivedMarkers(currentTime: bigint): void {
    const markers = this.renderer.sceneExtensions.get(Markers.extensionId);
    const anchorExtension = this.renderer.sceneExtensions.get(TrafficControlAnchors.extensionId);
    if (!(markers instanceof Markers) || !(anchorExtension instanceof TrafficControlAnchors)) {
      return;
    }

    const localization =
      this.#latestLocalization && this.#latestLocalization.receiveTime <= currentTime
        ? this.#latestLocalization
        : undefined;
    const trafficLights =
      this.#latestTrafficLights && this.#latestTrafficLights.receiveTime <= currentTime
        ? this.#latestTrafficLights
        : undefined;
    const latestAnchorReceiveTime = anchorExtension.getLatestAnchorReceiveTime();
    const anchorReceiveTime =
      latestAnchorReceiveTime != undefined && latestAnchorReceiveTime <= currentTime
        ? latestAnchorReceiveTime
        : undefined;
    const visuals = collectTrafficLightVisuals(
      localization?.message,
      anchorExtension.getTrafficLightAnchors(),
      trafficLights?.message,
      trafficLights?.receiveTime,
      currentTime,
    );
    const signature = buildSignature(
      localization?.receiveTime,
      anchorReceiveTime,
      trafficLights?.receiveTime,
      visuals,
    );
    if (signature === this.#lastPublishedSignature) {
      const topicMarkers = markers.renderables.get(TOPIC_NAME);
      if (topicMarkers) {
        topicMarkers.userData.receiveTime = currentTime;
      }
      return;
    }

    const receiveTime = trafficLights?.receiveTime ?? anchorReceiveTime ?? currentTime;
    markers.addMarkerArray(TOPIC_NAME, buildMarkers(receiveTime, visuals), receiveTime);
    this.#lastPublishedSignature = signature;
  }
}

function collectTrafficLightVisuals(
  localization: LocalizationMessageLike | undefined,
  anchors: readonly TrafficControlAnchor[],
  trafficLights: TrafficLightsMessageLike | undefined,
  trafficLightsReceiveTime: bigint | undefined,
  currentTime: bigint,
): TrafficLightVisual[] {
  const currentLaneId = getLocalizationLaneId(localization);
  if (currentLaneId === 0) {
    return [];
  }

  const visuals: TrafficLightVisual[] = [];
  for (const anchor of anchors.filter((currentAnchor) =>
    currentAnchor.hdLaneIds.includes(currentLaneId),
  )) {
    const trafficLight = findTrafficLightForAnchor(
      anchor,
      trafficLights,
      trafficLightsReceiveTime,
      currentTime,
    );
    if (!trafficLight) {
      continue;
    }
    visuals.push({
      laneId: anchor.laneId,
      x: anchor.position.x,
      y: anchor.position.y,
      heading: anchor.heading,
      label: trafficLight.label,
      color: trafficLight.color,
    });
  }
  return visuals;
}

function buildSignature(
  localizationReceiveTime: bigint | undefined,
  emLanesReceiveTime: bigint | undefined,
  trafficLightsReceiveTime: bigint | undefined,
  visuals: readonly TrafficLightVisual[],
): string {
  return [
    localizationReceiveTime ?? 0n,
    emLanesReceiveTime ?? 0n,
    trafficLightsReceiveTime ?? 0n,
    visuals
      .map((visual) =>
        [
          visual.laneId,
          visual.x.toFixed(3),
          visual.y.toFixed(3),
          visual.heading.toFixed(3),
          visual.label,
          visual.color.r,
          visual.color.g,
          visual.color.b,
        ].join(":"),
      )
      .join("|"),
  ].join("/");
}

function buildMarkers(receiveTime: bigint, visuals: readonly TrafficLightVisual[]): Marker[] {
  const stamp = fromNanoSec(receiveTime);
  const markers: Marker[] = [makeDeleteAllMarker(stamp)];
  let id = 1;

  for (const visual of visuals) {
    markers.push(makeTrafficLightMarker(stamp, id++, visual));
    markers.push(makeTrafficLightTextMarker(stamp, id++, visual));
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

function makeTrafficLightMarker(
  stamp: ReturnType<typeof fromNanoSec>,
  id: number,
  visual: TrafficLightVisual,
): Marker {
  return {
    header: { frame_id: VEHICLE_FRAME_ID, stamp },
    ns: "traffic_light",
    id,
    type: MarkerType.SPHERE,
    action: MarkerAction.ADD,
    pose: {
      position: { x: visual.x, y: visual.y, z: 3 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
    scale: { x: 2, y: 2, z: 2 },
    color: visual.color,
    lifetime: ZERO_TIME,
    frame_locked: false,
    points: [],
    colors: [],
    text: "",
    mesh_resource: "",
    mesh_use_embedded_materials: false,
  };
}

function makeTrafficLightTextMarker(
  stamp: ReturnType<typeof fromNanoSec>,
  id: number,
  visual: TrafficLightVisual,
): Marker {
  return {
    header: { frame_id: VEHICLE_FRAME_ID, stamp },
    ns: "traffic_light_info",
    id,
    type: MarkerType.TEXT_VIEW_FACING,
    action: MarkerAction.ADD,
    pose: {
      position: { x: visual.x, y: visual.y, z: 4.5 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
    scale: { x: 0.1, y: 1, z: 1 },
    color: visual.color,
    lifetime: ZERO_TIME,
    frame_locked: false,
    points: [],
    colors: [],
    text: visual.label,
    mesh_resource: "",
    mesh_use_embedded_materials: false,
  };
}
