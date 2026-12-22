// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { fromNanoSec, toNanoSec } from "@lichtblick/rostime";
import { MessageEvent } from "@lichtblick/suite";

import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { SceneExtension } from "../SceneExtension";
import { Marker, MarkerAction, MarkerType } from "../ros";
import { Markers } from "./Markers";
import {
  collectLaneAnchors,
  EmLanesMessageLike,
  formatTrafficControlAnchorText,
  ROADMARK_TYPE_STOP_LINE,
  ROADMARK_TYPE_TOLL_STOP_LINE,
  TOLL_GATE_ANCHOR_NAMESPACE,
  TrafficControlAnchor,
  TRAFFIC_LIGHT_ANCHOR_NAMESPACE,
  toTrafficControlAnchor,
  yawToQuat,
} from "./TrafficControlShared";

const EM_LANES_TOPIC = "/perception/em/lanes";
export const TRAFFIC_LIGHT_ANCHORS_TOPIC = "traffic_light_anchors";
export const TOLL_GATE_ANCHORS_TOPIC = "toll_gate_anchors";
const VEHICLE_FRAME_ID = "vehicle";
const ZERO_TIME = fromNanoSec(0n);

export class TrafficControlAnchors extends SceneExtension {
  public static extensionId = "foxglove.TrafficControlAnchors";

  #latestSource:
    | {
        message: EmLanesMessageLike;
        receiveTime: bigint;
      }
    | undefined;

  #latestTrafficLightAnchors: TrafficControlAnchor[] = [];
  #latestTollGateAnchors: TrafficControlAnchor[] = [];
  #lastPublishedSignature: string | undefined;

  public constructor(renderer: IRenderer, name: string = TrafficControlAnchors.extensionId) {
    super(name, renderer);
  }

  public override getSubscriptions(): readonly AnyRendererSubscription[] {
    return [
      {
        type: "topic",
        topicName: EM_LANES_TOPIC,
        subscription: {
          handler: this.#handleEmLanes,
          shouldSubscribe: () => true,
        },
      },
    ];
  }

  public override removeAllRenderables(): void {
    // Marker storage is owned by Markers and is cleared globally on seek.
    // Retain the source cache so a same-time subscription backfill can rebuild
    // immediately; #publishDerivedMarkers rejects it after a backward seek if
    // it belongs to the future.
    this.#lastPublishedSignature = undefined;
  }

  public override startFrame(): void {
    this.#publishDerivedMarkers(this.renderer.currentTime);
  }

  public getTrafficLightAnchors(): readonly TrafficControlAnchor[] {
    return this.#latestTrafficLightAnchors;
  }

  public getTollGateAnchors(): readonly TrafficControlAnchor[] {
    return this.#latestTollGateAnchors;
  }

  public getLatestAnchorReceiveTime(): bigint | undefined {
    return this.#latestSource?.receiveTime;
  }

  #handleEmLanes = (messageEvent: MessageEvent): void => {
    if (!isRawEmLanesMessage(messageEvent.message)) {
      return;
    }
    this.#latestSource = {
      message: messageEvent.message,
      receiveTime: toNanoSec(messageEvent.receiveTime),
    };
  };

  #publishDerivedMarkers(currentTime: bigint): void {
    const source =
      this.#latestSource && this.#latestSource.receiveTime <= currentTime
        ? this.#latestSource
        : undefined;
    const trafficLightAnchors = collectLaneAnchors(source?.message, ROADMARK_TYPE_STOP_LINE)
      .map(toTrafficControlAnchor)
      .sort((a, b) => a.laneId - b.laneId);
    const tollGateAnchors = collectLaneAnchors(source?.message, ROADMARK_TYPE_TOLL_STOP_LINE)
      .map(toTrafficControlAnchor)
      .sort((a, b) => a.laneId - b.laneId);
    const signature = buildAnchorSignature(trafficLightAnchors, tollGateAnchors);

    this.#latestTrafficLightAnchors = trafficLightAnchors;
    this.#latestTollGateAnchors = tollGateAnchors;

    const markers = this.renderer.sceneExtensions.get(Markers.extensionId);
    if (!(markers instanceof Markers)) {
      return;
    }

    if (signature === this.#lastPublishedSignature) {
      return;
    }

    const receiveTime = source?.receiveTime ?? currentTime;
    markers.addMarkerArray(
      TRAFFIC_LIGHT_ANCHORS_TOPIC,
      buildAnchorMarkerArray(trafficLightAnchors, TRAFFIC_LIGHT_ANCHOR_NAMESPACE, receiveTime),
      receiveTime,
    );
    markers.addMarkerArray(
      TOLL_GATE_ANCHORS_TOPIC,
      buildAnchorMarkerArray(tollGateAnchors, TOLL_GATE_ANCHOR_NAMESPACE, receiveTime),
      receiveTime,
    );

    this.#lastPublishedSignature = signature;
  }
}

function isRawEmLanesMessage(message: unknown): message is EmLanesMessageLike {
  return (
    message != undefined &&
    typeof message === "object" &&
    ("lane_info" in (message as Record<string, unknown>) ||
      "lane_mark" in (message as Record<string, unknown>) ||
      "left_road_boudary" in (message as Record<string, unknown>) ||
      "right_road_boudary" in (message as Record<string, unknown>))
  );
}

function buildAnchorMarkerArray(
  anchors: readonly TrafficControlAnchor[],
  namespace: string,
  receiveTime: bigint,
): Marker[] {
  const stamp = fromNanoSec(receiveTime);
  return [
    makeDeleteAllMarker(VEHICLE_FRAME_ID, stamp),
    ...anchors.map((anchor, index) => makeAnchorMarker(namespace, index + 1, stamp, anchor)),
  ];
}

function buildAnchorSignature(
  trafficLightAnchors: readonly TrafficControlAnchor[],
  tollGateAnchors: readonly TrafficControlAnchor[],
): string {
  return [
    buildAnchorListSignature(trafficLightAnchors),
    buildAnchorListSignature(tollGateAnchors),
  ].join("/");
}

function buildAnchorListSignature(anchors: readonly TrafficControlAnchor[]): string {
  return anchors
    .map((anchor) =>
      [
        anchor.laneId,
        anchor.hdLaneIds.join(","),
        anchor.position.x.toFixed(3),
        anchor.position.y.toFixed(3),
        anchor.heading.toFixed(3),
        anchor.width.toFixed(3),
      ].join(":"),
    )
    .join("|");
}

function makeAnchorMarker(
  namespace: string,
  id: number,
  stamp: ReturnType<typeof fromNanoSec>,
  anchor: TrafficControlAnchor,
): Marker {
  return {
    header: { frame_id: VEHICLE_FRAME_ID, stamp },
    ns: namespace,
    id,
    type: MarkerType.CUBE,
    action: MarkerAction.ADD,
    pose: {
      position: { x: anchor.position.x, y: anchor.position.y, z: 0 },
      orientation: yawToQuat(anchor.heading),
    },
    scale: { x: 0.01, y: anchor.width, z: 0.01 },
    color: { r: 1, g: 1, b: 1, a: 0 },
    lifetime: ZERO_TIME,
    frame_locked: false,
    points: [],
    colors: [],
    text: formatTrafficControlAnchorText(anchor),
    mesh_resource: "",
    mesh_use_embedded_materials: false,
  };
}

function makeDeleteAllMarker(frameId: string, stamp: ReturnType<typeof fromNanoSec>): Marker {
  return {
    header: { frame_id: frameId, stamp },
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
