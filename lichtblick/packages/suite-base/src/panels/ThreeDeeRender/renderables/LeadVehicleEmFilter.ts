// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { toNanoSec } from "@lichtblick/rostime";
import type { MessageEvent } from "@lichtblick/suite";
import {
  buildEmObstacleMarkers,
  isLeadVehiclePredictionTopic,
  LEAD_VEHICLE_PREDICTION_TOPIC,
  SLAVE_LEAD_VEHICLE_PREDICTION_TOPIC,
} from "@lichtblick/suite-base/messageConverters/obstacleConverters";
import type { Obj } from "@lichtblick/suite-base/messageConverters/markerHelpers";
import { getEffectiveEventTimeNs } from "@lichtblick/suite-base/util/messageTime";

import type { AnyRendererSubscription, IRenderer } from "../IRenderer";
import { SceneExtension } from "../SceneExtension";
import { resolveBoardTopic } from "../boardTopics";
import type { Marker } from "../ros";
import { Markers, normalizeMarker } from "./Markers";

const EM_OBSTACLES_TOPIC = "/perception/em/obstacles";
const PREDICTION_SCHEMA = new Set(["perception_em_msgs.msg.PredictionLeadVehicles"]);
const EM_OBSTACLES_SCHEMA = new Set(["perception_em_msgs.msg.EmObstacles"]);
const MAX_PREDICTION_HISTORY = 4_096;
const MAX_PREDICTION_SKEW_NS = 150_000_000n;

type CachedEmObstacles = {
  event: MessageEvent;
  message: Obj;
  messageTime: bigint;
  receiveTime: bigint;
};

export type PredictionLeadVehicleState = {
  count: number;
  receiveTime: bigint;
};

export function findPredictionLeadVehicleState(
  states: readonly PredictionLeadVehicleState[],
  emReceiveTime: bigint,
  currentTime: bigint,
): PredictionLeadVehicleState | undefined {
  let closest: PredictionLeadVehicleState | undefined;
  let smallestSkew: bigint | undefined;
  for (const state of states) {
    if (state.receiveTime > currentTime) {
      break;
    }
    const skew = emReceiveTime - state.receiveTime;
    const absoluteSkew = skew < 0n ? -skew : skew;
    if (smallestSkew == undefined || absoluteSkew < smallestSkew) {
      closest = state;
      smallestSkew = absoluteSkew;
    }
  }
  return closest && smallestSkew != undefined && smallestSkew <= MAX_PREDICTION_SKEW_NS
    ? closest
    : undefined;
}

/**
 * Correlates raw EM geometry with the visible prediction layer, then replaces the
 * current frame's marker snapshot on the original EM topic. No synthetic topic is
 * created: the user retains the normal EM topic, settings, legend, and selection.
 */
export class LeadVehicleEmFilter extends SceneExtension {
  public static extensionId = "foxglove.LeadVehicleEmFilter";

  #emByTopic = new Map<string, CachedEmObstacles>();
  #predictionStatesByTopic = new Map<string, PredictionLeadVehicleState[]>();
  #lastPublishedSignatureByTopic = new Map<string, string>();
  #configVersion = 0;

  public constructor(renderer: IRenderer) {
    super(LeadVehicleEmFilter.extensionId, renderer);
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
          shouldSubscribe: (topic) => this.#isVisibleEmObstaclesTopic(topic),
        },
      },
      {
        type: "schema",
        schemaNames: PREDICTION_SCHEMA,
        subscription: {
          handler: this.#handlePrediction,
          requiresAllMessages: true,
          shouldSubscribe: (topic) => this.#isVisiblePredictionTopic(topic),
        },
      },
    ];
  }

  public override removeAllRenderables(): void {
    this.#emByTopic.clear();
    this.#predictionStatesByTopic.clear();
    this.#lastPublishedSignatureByTopic.clear();
    super.removeAllRenderables();
  }

  public override startFrame(currentTime: bigint): void {
    for (const [topic, em] of this.#emByTopic) {
      if (em.receiveTime > currentTime || !this.#isVisibleEmObstaclesTopic(topic)) {
        continue;
      }

      const predictionTopic = predictionTopicForEmObstacles(topic);
      const predictionVisible =
        predictionTopic != undefined &&
        this.renderer.config.topics[predictionTopic]?.visible === true;
      const prediction = predictionVisible
        ? findPredictionLeadVehicleState(
            this.#predictionStatesByTopic.get(predictionTopic!) ?? [],
            em.receiveTime,
            currentTime,
          )
        : undefined;
      const filterPlatoonLead = prediction?.count != undefined && prediction.count > 0;
      const signature = [
        em.receiveTime,
        em.messageTime,
        predictionVisible,
        prediction?.receiveTime ?? "none",
        prediction?.count ?? "none",
        this.#configVersion,
      ].join(":");
      if (this.#lastPublishedSignatureByTopic.get(topic) === signature) {
        continue;
      }

      const markerExtension = this.renderer.sceneExtensions.get(Markers.extensionId);
      if (!(markerExtension instanceof Markers)) {
        continue;
      }
      const markers = buildEmObstacleMarkers(em.message, em.event, {
        filterPlatoonLead,
        topicConfig: this.renderer.config.topics[topic],
      }).map((marker) => normalizeMarker(marker as Marker));
      markerExtension.addMarkerArray(topic, markers, em.receiveTime);
      this.#lastPublishedSignatureByTopic.set(topic, signature);
    }
  }

  #handleConfigChange = (): void => {
    this.#configVersion++;
    for (const [predictionTopic] of this.#predictionStatesByTopic) {
      if (this.renderer.config.topics[predictionTopic]?.visible !== true) {
        this.#predictionStatesByTopic.delete(predictionTopic);
      }
    }
  };

  #handleEmObstacles = (event: MessageEvent): void => {
    if (!this.#isVisibleEmObstaclesTopic(event.topic)) {
      return;
    }
    this.#emByTopic.set(event.topic, {
      event,
      message: event.message as Obj,
      messageTime: getEffectiveEventTimeNs(event),
      receiveTime: toNanoSec(event.receiveTime),
    });
  };

  #handlePrediction = (event: MessageEvent): void => {
    if (
      !this.#isVisiblePredictionTopic(event.topic) ||
      !isLeadVehiclePredictionTopic(event.topic)
    ) {
      return;
    }
    const message = event.message as Obj;
    const count = Array.isArray(message.prediction_lead_vehicle)
      ? message.prediction_lead_vehicle.length
      : 0;
    const receiveTime = toNanoSec(event.receiveTime);
    const states = this.#predictionStatesByTopic.get(event.topic) ?? [];
    const index = states.findIndex((state) => state.receiveTime === receiveTime);
    if (index >= 0) {
      states[index] = { count, receiveTime };
    } else {
      states.push({ count, receiveTime });
      states.sort((a, b) =>
        a.receiveTime < b.receiveTime ? -1 : a.receiveTime > b.receiveTime ? 1 : 0,
      );
      if (states.length > MAX_PREDICTION_HISTORY) {
        states.shift();
      }
    }
    this.#predictionStatesByTopic.set(event.topic, states);
  };

  #isVisibleEmObstaclesTopic(topic: string): boolean {
    return (
      topic === resolveBoardTopic(EM_OBSTACLES_TOPIC, this.renderer.boardMode) &&
      this.renderer.config.topics[topic]?.visible === true
    );
  }

  #isVisiblePredictionTopic(topic: string): boolean {
    const emTopic = resolveBoardTopic(EM_OBSTACLES_TOPIC, this.renderer.boardMode);
    return (
      topic === resolveBoardTopic(LEAD_VEHICLE_PREDICTION_TOPIC, this.renderer.boardMode) &&
      emTopic != undefined &&
      this.renderer.config.topics[emTopic]?.visible === true &&
      this.renderer.config.topics[topic]?.visible === true
    );
  }
}

function predictionTopicForEmObstacles(emTopic: string): string | undefined {
  if (emTopic === EM_OBSTACLES_TOPIC) {
    return LEAD_VEHICLE_PREDICTION_TOPIC;
  }
  if (emTopic === "/slave/perception/em/obstacles") {
    return SLAVE_LEAD_VEHICLE_PREDICTION_TOPIC;
  }
  return undefined;
}
