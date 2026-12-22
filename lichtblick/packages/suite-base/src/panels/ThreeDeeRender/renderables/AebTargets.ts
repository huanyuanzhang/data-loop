// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { fromNanoSec, toNanoSec } from "@lichtblick/rostime";
import { MessageEvent } from "@lichtblick/suite";
import { getEffectiveEventTimeNs } from "@lichtblick/suite-base/util/messageTime";

import { AEB_LABEL_COLOR } from "../../../messageConverters/colors";
import { makeDeleteAll, makeText, type Obj } from "../../../messageConverters/markerHelpers";
import { shouldShowDebugObstacle } from "../../../messageConverters/obstacleConverters";
import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { SceneExtension } from "../SceneExtension";
import { resolveBoardTopic } from "../boardTopics";
import { Marker } from "../ros";
import { Markers, normalizeMarker } from "./Markers";

export const AEB_TARGETS_TOPIC = "safety_aeb_targets";
export const EM_OBSTACLES_TOPIC = "/perception/em/obstacles";
export const SAFETY_RELATED_OBSTACLES_TOPIC = "/perception/em/safety_related_obstacles";
export const SLAVE_EM_OBSTACLES_TOPIC = "/slave/perception/em/obstacles";
export const SLAVE_SAFETY_RELATED_OBSTACLES_TOPIC = "/slave/perception/em/safety_related_obstacles";
const EM_OBSTACLES_SCHEMA = new Set(["perception_em_msgs.msg.EmObstacles"]);
const AEB_OBSTACLE_INDICES = [1, 3, 5] as const;
const AEB_LABEL_TEXT = "AEB-T";
const AEB_LABEL_FONT_SIZE = 18;
const AEB_LABEL_WORLD_FONT_SIZE = 1.2;
const AEB_LABEL_SCREEN_FONT_SIZE = 26;
const AEB_LABEL_HEIGHT_OFFSET = 0.6;
const AEB_LABEL_REAR_OFFSET = 0.4;
const AEB_LABEL_BACKGROUND_ALPHA = 0.92;
const AEB_LABEL_OUTLINE_COLOR = { r: 0, g: 0, b: 0, a: 1 };
const AEB_LABEL_OUTLINE_OFFSETS = [
  { x: -2, y: -2 },
  { x: -2, y: 0 },
  { x: -2, y: 2 },
  { x: 0, y: -2 },
  { x: 0, y: 2 },
  { x: 2, y: -2 },
  { x: 2, y: 0 },
  { x: 2, y: 2 },
] as const;
type CachedMessage = {
  message: Obj;
  messageTime: bigint;
  receiveTime: bigint;
};

export class AebTargets extends SceneExtension {
  public static extensionId = "foxglove.AebTargets";

  #safety: CachedMessage | undefined;
  #obstacles: CachedMessage | undefined;
  #dirty = false;

  public constructor(renderer: IRenderer) {
    super(AebTargets.extensionId, renderer);
    renderer.on("configChange", this.#handleConfigChange);
  }

  public override dispose(): void {
    this.renderer.off("configChange", this.#handleConfigChange);
    super.dispose();
  }

  public override getSubscriptions(): readonly AnyRendererSubscription[] {
    return [
      {
        type: "schema",
        schemaNames: EM_OBSTACLES_SCHEMA,
        subscription: {
          handler: this.#handleEmObstacles,
          shouldSubscribe: (topic) => getAebSourceKind(topic, this.renderer.boardMode) != undefined,
        },
      },
    ];
  }

  public override removeAllRenderables(): void {
    this.#safety = undefined;
    this.#obstacles = undefined;
    this.#dirty = false;
    super.removeAllRenderables();
  }

  public override startFrame(): void {
    if (!this.#dirty) {
      return;
    }
    const markerTime =
      this.#obstacles?.messageTime ?? this.#safety?.messageTime ?? this.renderer.currentTime;
    const receiveTime =
      this.#obstacles?.receiveTime ?? this.#safety?.receiveTime ?? this.renderer.currentTime;
    const obstacleTopic = resolveBoardTopic(EM_OBSTACLES_TOPIC, this.renderer.boardMode);
    this.#publish(
      receiveTime,
      buildAebTargetMarkers(
        this.#safety?.message,
        this.#obstacles?.message,
        obstacleTopic != undefined ? this.renderer.config.topics[obstacleTopic] : undefined,
        markerTime,
      ),
    );
    this.#dirty = false;
  }

  #handleConfigChange = (): void => {
    if (this.#obstacles) {
      this.#dirty = true;
    }
  };

  #handleEmObstacles = (event: MessageEvent): void => {
    const cached = {
      message: event.message as Obj,
      messageTime: getEffectiveEventTimeNs(event),
      receiveTime: toNanoSec(event.receiveTime),
    };
    const sourceKind = getAebSourceKind(event.topic, this.renderer.boardMode);
    if (sourceKind == undefined) {
      return;
    }
    if (sourceKind === "safety") {
      this.#safety = cached;
    } else {
      this.#obstacles = cached;
    }
    this.#dirty = true;
  };

  #publish(receiveTime: bigint, markers: Marker[]): void {
    const markerExtension = this.renderer.sceneExtensions.get(Markers.extensionId);
    if (markerExtension instanceof Markers) {
      markerExtension.addMarkerArray(AEB_TARGETS_TOPIC, markers, receiveTime);
    }
  }
}

export function getAebSourceKind(
  topic: string,
  board: "main" | "slave",
): "safety" | "obstacles" | undefined {
  if (topic === resolveBoardTopic(SAFETY_RELATED_OBSTACLES_TOPIC, board)) {
    return "safety";
  }
  return topic === resolveBoardTopic(EM_OBSTACLES_TOPIC, board) ? "obstacles" : undefined;
}

export function buildAebTargetMarkers(
  safetyMessage: Obj | undefined,
  obstaclesMessage: Obj | undefined,
  topicConfig: unknown,
  markerTime: bigint,
): Marker[] {
  const stamp = fromNanoSec(markerTime);
  const markers: Marker[] = [normalizeMarker(makeDeleteAll("vehicle", stamp))];
  const targets = safetyMessage?.em_obstacle;
  const obstacles = obstaclesMessage?.em_obstacle;
  if (!Array.isArray(targets) || !Array.isArray(obstacles)) {
    return markers;
  }
  const targetIds = new Set<number>();
  for (const index of AEB_OBSTACLE_INDICES) {
    const id = Number((targets[index] as Obj | undefined)?.id);
    if (Number.isFinite(id) && id > 0) {
      targetIds.add(id);
    }
  }
  const byId = new Map<number, Obj>();
  for (const obstacle of obstacles as Obj[]) {
    const id = Number(obstacle.id);
    if (
      Number.isFinite(id) &&
      id > 0 &&
      shouldShowDebugObstacle({ topicConfig }, obstacle.is_debug_obstacle)
    ) {
      byId.set(id, obstacle);
    }
  }
  const header: Obj = { frame_id: "vehicle", stamp };
  let markerId = 0;
  for (const id of targetIds) {
    const obstacle = byId.get(id);
    const position = obstacle?.position as Obj | undefined;
    const x = Number(position?.x);
    const y = Number(position?.y);
    const z = Number(position?.z);
    const length = Number(obstacle?.length);
    const height = Number(obstacle?.height);
    const theta = Number(obstacle?.theta ?? 0);
    if (![x, y, z, length, height, theta].every(Number.isFinite)) {
      continue;
    }
    const rearDistance = length / 2 + AEB_LABEL_REAR_OFFSET;
    const labelX = x - rearDistance * Math.cos(theta);
    const labelY = y - rearDistance * Math.sin(theta);
    const labelZ = z + height + AEB_LABEL_HEIGHT_OFFSET;
    for (const offset of AEB_LABEL_OUTLINE_OFFSETS) {
      markers.push(
        normalizeMarker(
          makeText(
            "aeb",
            markerId++,
            header,
            labelX,
            labelY,
            labelZ,
            AEB_LABEL_TEXT,
            AEB_LABEL_OUTLINE_COLOR,
            AEB_LABEL_FONT_SIZE,
            true,
            false,
            {
              backgroundAlpha: 0,
              screenOffset: offset,
              worldFontSize: AEB_LABEL_WORLD_FONT_SIZE,
              screenFontSize: AEB_LABEL_SCREEN_FONT_SIZE,
              renderOrder: 2_000,
            },
          ),
        ),
      );
    }
    markers.push(
      normalizeMarker(
        makeText(
          "aeb",
          markerId++,
          header,
          labelX,
          labelY,
          labelZ,
          AEB_LABEL_TEXT,
          AEB_LABEL_COLOR,
          AEB_LABEL_FONT_SIZE,
          true,
          false,
          {
            backgroundAlpha: AEB_LABEL_BACKGROUND_ALPHA,
            worldFontSize: AEB_LABEL_WORLD_FONT_SIZE,
            screenFontSize: AEB_LABEL_SCREEN_FONT_SIZE,
            renderOrder: 2_001,
          },
        ),
      ),
    );
  }
  return markers;
}
