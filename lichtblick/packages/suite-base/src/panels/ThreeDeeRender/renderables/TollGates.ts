// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { SceneEntity, SceneEntityDeletionType } from "@foxglove/schemas";

import { fromNanoSec, toNanoSec } from "@lichtblick/rostime";
import { SettingsTreeAction } from "@lichtblick/suite";
import { timePolicy } from "@lichtblick/suite-base/util/timePolicy";

import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { SELECTED_ID_VARIABLE } from "../Renderable";
import { SceneExtension } from "../SceneExtension";
import { SettingsTreeEntry, SettingsTreeNodeWithActionHandler } from "../SettingsManager";
import { LayerSettingsEntity } from "../settings";
import { makePose } from "../transforms";
import { TopicEntities } from "./TopicEntities";
import { TrafficControlAnchors } from "./TrafficControlAnchors";
import {
  getTollGateState,
  TrafficControlAnchor,
  TollAccessMessageLike,
  yawToQuat,
} from "./TrafficControlShared";
import { PrimitivePool } from "./primitives/PrimitivePool";

const TOPIC_NAME = "toll_gate_state";
const TOLL_ACCESS_TOPIC = "/perception/nn/tan";
const VEHICLE_FRAME_ID = "vehicle";
const ZERO_TIME = fromNanoSec(0n);

const DEFAULT_SETTINGS: LayerSettingsEntity = {
  visible: true,
  showOutlines: true,
  color: undefined,
  selectedIdVariable: undefined,
};

const TOLL_GATE_POLE_THICKNESS = 0.36;
const TOLL_GATE_POLE_HEIGHT = 3.6;
const TOLL_GATE_ARM_THICKNESS = 0.28;
const TOLL_GATE_TEXT_Z = 4.8;
const TOLL_GATE_TEXT_SIZE = 1.4;

type TollGateVisual = {
  laneId: number;
  x: number;
  y: number;
  heading: number;
  width: number;
  label: string;
  color: { r: number; g: number; b: number; a: number };
  raised: number;
};

export class TollGates extends SceneExtension<TopicEntities> {
  public static extensionId = "foxglove.TollGates";

  #primitivePool = new PrimitivePool(this.renderer);
  #latestTollAccess:
    | {
        message: TollAccessMessageLike;
        receiveTime: bigint;
      }
    | undefined;
  #lastPublishedSignature: string | undefined;

  public constructor(renderer: IRenderer, name: string = TollGates.extensionId) {
    super(name, renderer);
  }

  public override getSubscriptions(): readonly AnyRendererSubscription[] {
    return [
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

  public override settingsNodes(): SettingsTreeEntry[] {
    const config = (this.renderer.config.topics[TOPIC_NAME] ?? {}) as Partial<LayerSettingsEntity>;
    const node: SettingsTreeNodeWithActionHandler = {
      label: TOPIC_NAME,
      type: "foxglove.SceneEntity",
      icon: "Shapes",
      order: TOPIC_NAME,
      fields: {
        color: { label: "Color", input: "rgba", value: config.color },
        showOutlines: {
          label: "Show outlines",
          input: "boolean",
          value: config.showOutlines ?? DEFAULT_SETTINGS.showOutlines,
        },
        selectedIdVariable: {
          label: "Selection Variable",
          input: "string",
          help: "When selecting a toll gate, this global variable will be set to the entity ID",
          value: config.selectedIdVariable,
          placeholder: SELECTED_ID_VARIABLE,
        },
      },
      visible: config.visible ?? DEFAULT_SETTINGS.visible,
      handler: this.handleSettingsAction,
    };
    return [{ path: ["topics", TOPIC_NAME], node }];
  }

  public override handleSettingsAction = (action: SettingsTreeAction): void => {
    const path = action.payload.path;
    if (action.action !== "update" || path.length !== 3) {
      return;
    }

    this.saveSetting(path, action.payload.value);

    const topicEntities = this.renderables.get(TOPIC_NAME);
    if (topicEntities) {
      const settings = this.renderer.config.topics[TOPIC_NAME] as
        | Partial<LayerSettingsEntity>
        | undefined;
      topicEntities.userData.settings = { ...DEFAULT_SETTINGS, ...settings };
      topicEntities.updateSettings();
    }
  };

  public override removeAllRenderables(): void {
    super.removeAllRenderables();
    // Keep the latest input across seek-driven clears; publish filters out a
    // future value after backward seeks until backfill supplies an older one.
    this.#lastPublishedSignature = undefined;
  }

  public override startFrame(
    currentTime: bigint,
    renderFrameId: string,
    fixedFrameId: string,
  ): void {
    this.#publishDerivedEntities(currentTime);
    for (const renderable of this.renderables.values()) {
      renderable.startFrame(currentTime, renderFrameId, fixedFrameId);
    }
  }

  public override dispose(): void {
    super.dispose();
    this.#primitivePool.dispose();
  }

  #handleTollAccess = (messageEvent: {
    message: unknown;
    receiveTime: { sec: number; nsec: number };
  }): void => {
    this.#latestTollAccess = {
      message: messageEvent.message as TollAccessMessageLike,
      receiveTime: toNanoSec(messageEvent.receiveTime),
    };
  };

  #publishDerivedEntities(currentTime: bigint): void {
    const anchorExtension = this.renderer.sceneExtensions.get(TrafficControlAnchors.extensionId);
    if (!(anchorExtension instanceof TrafficControlAnchors)) {
      return;
    }

    const anchors = anchorExtension.getTollGateAnchors();
    const tollAccess =
      this.#latestTollAccess &&
      this.#latestTollAccess.receiveTime <= currentTime &&
      currentTime - this.#latestTollAccess.receiveTime <= timePolicy.tollAccess.durationNs
        ? this.#latestTollAccess
        : undefined;
    const tollGateState = getTollGateState(tollAccess?.message);
    const visuals = collectTollGateVisuals(anchors, tollGateState);
    const signature = buildSignature(visuals);
    const topicEntities = this.#getTopicEntities();
    if (signature === this.#lastPublishedSignature) {
      return;
    }

    const latestAnchorReceiveTime = anchorExtension.getLatestAnchorReceiveTime();
    const anchorReceiveTime =
      latestAnchorReceiveTime != undefined && latestAnchorReceiveTime <= currentTime
        ? latestAnchorReceiveTime
        : undefined;
    const receiveTime = tollAccess?.receiveTime ?? anchorReceiveTime ?? 0n;
    topicEntities.deleteEntities({
      timestamp: fromNanoSec(receiveTime),
      type: SceneEntityDeletionType.ALL,
      id: "",
    });
    for (const entity of buildEntities(receiveTime, visuals)) {
      topicEntities.addOrUpdateEntity(entity, receiveTime);
    }
    topicEntities.userData.receiveTime = receiveTime;
    this.#lastPublishedSignature = signature;
  }

  #getTopicEntities(): TopicEntities {
    let topicEntities = this.renderables.get(TOPIC_NAME);
    if (!topicEntities) {
      const userSettings = this.renderer.config.topics[TOPIC_NAME] as
        | Partial<LayerSettingsEntity>
        | undefined;
      topicEntities = new TopicEntities(TOPIC_NAME, this.#primitivePool, this.renderer, {
        receiveTime: -1n,
        messageTime: -1n,
        frameId: VEHICLE_FRAME_ID,
        pose: makePose(),
        settingsPath: ["topics", TOPIC_NAME],
        topic: TOPIC_NAME,
        settings: { ...DEFAULT_SETTINGS, ...userSettings },
      });
      this.renderables.set(TOPIC_NAME, topicEntities);
      this.add(topicEntities);
    }
    return topicEntities;
  }
}

function collectTollGateVisuals(
  anchors: readonly TrafficControlAnchor[],
  tollGateState: ReturnType<typeof getTollGateState>,
): TollGateVisual[] {
  if (!tollGateState.isRenderable) {
    return [];
  }
  return [...anchors]
    .sort((a, b) => a.laneId - b.laneId)
    .map((anchor) => ({
      laneId: anchor.laneId,
      x: anchor.position.x,
      y: anchor.position.y,
      heading: anchor.heading,
      width: anchor.width,
      label: tollGateState.label,
      color: tollGateState.color,
      raised: tollGateState.raised,
    }));
}

function buildSignature(visuals: readonly TollGateVisual[]): string {
  return visuals
    .map((visual) =>
      [
        visual.laneId,
        visual.x.toFixed(3),
        visual.y.toFixed(3),
        visual.heading.toFixed(3),
        visual.width.toFixed(3),
        visual.label,
        visual.raised,
      ].join(":"),
    )
    .join("|");
}

function buildEntities(receiveTime: bigint, visuals: readonly TollGateVisual[]): SceneEntity[] {
  const timestamp = fromNanoSec(receiveTime);
  return visuals.map((visual) => ({
    timestamp,
    frame_id: VEHICLE_FRAME_ID,
    id: `toll_gate:${visual.laneId}`,
    lifetime: ZERO_TIME,
    frame_locked: false,
    metadata: [],
    arrows: [],
    cubes: buildCubes(visual),
    spheres: [],
    cylinders: [],
    lines: [],
    triangles: [],
    texts: [
      {
        pose: {
          position: { x: visual.x, y: visual.y, z: TOLL_GATE_TEXT_Z },
          orientation: { x: 0, y: 0, z: 0, w: 1 },
        },
        billboard: true,
        font_size: TOLL_GATE_TEXT_SIZE,
        scale_invariant: false,
        color: visual.color,
        text: `TOLL_GATE ${visual.label}`,
      },
    ],
    models: [],
  }));
}

function buildCubes(visual: TollGateVisual): SceneEntity["cubes"] {
  if (visual.raised === 1) {
    return [
      {
        pose: {
          position: { x: visual.x, y: visual.y, z: TOLL_GATE_POLE_HEIGHT * 0.5 },
          orientation: yawToQuat(visual.heading),
        },
        size: {
          x: TOLL_GATE_POLE_THICKNESS,
          y: TOLL_GATE_POLE_THICKNESS,
          z: TOLL_GATE_POLE_HEIGHT,
        },
        color: visual.color,
      },
    ];
  }

  return [
    {
      pose: {
        position: { x: visual.x, y: visual.y, z: 3.0 },
        orientation: yawToQuat(visual.heading),
      },
      size: {
        x: TOLL_GATE_ARM_THICKNESS,
        y: Math.max(visual.width, 2.4),
        z: TOLL_GATE_ARM_THICKNESS,
      },
      color: visual.color,
    },
  ];
}
