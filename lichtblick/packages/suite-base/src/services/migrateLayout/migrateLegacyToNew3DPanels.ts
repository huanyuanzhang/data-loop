// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import * as _ from "lodash-es";

import { filterMap } from "@lichtblick/den/collection";
import { LayoutData } from "@lichtblick/suite-base/context/CurrentLayoutContext/actions";
import type { RendererConfig } from "@lichtblick/suite-base/panels/ThreeDeeRender/IRenderer";
import { DEFAULT_CAMERA_STATE } from "@lichtblick/suite-base/panels/ThreeDeeRender/cameraState";
import {
  getAllPanelIds,
  getPanelIdForType,
  getPanelTypeFromId,
} from "@lichtblick/suite-base/util/layout";

import { replacePanel } from "./replacePanel";

const DEFAULT_PUBLISH_SETTINGS: RendererConfig["publish"] = {
  type: "point",
  poseTopic: "/move_base_simple/goal",
  pointTopic: "/clicked_point",
  poseEstimateTopic: "/initialpose",
  poseEstimateXDeviation: 0.5,
  poseEstimateYDeviation: 0.5,
  poseEstimateThetaDeviation: _.round(Math.PI / 12, 8),
};
const AUTODRIVE_3D_TOPICS = new Set([
  "ego_model",
  "/debug_tool/viz/ego_model",
  "/perception/em/obstacles",
  "/perception/em/lanes",
  "/perception/em/prediction",
  "/perception/em/predictionleadervehicle",
  "/pnc/planning",
  "/pnc/ref_lines",
  "/pnc/control_debug",
  "/pnc/control/predicted_trajectory_topic",
]);
const EGO_VEHICLE_LAYER_ID = "foxglove.EgoVehicle";
const LEGACY_EGO_MODEL_TOPIC = "/debug_tool/viz/ego_model";
const EGO_MODEL_TOPIC = "ego_model";
type LegacyCameraState = {
  distance: number;
  perspective: boolean;
  phi: number;
  target: readonly [number, number, number];
  targetOffset: readonly [number, number, number];
  targetOrientation: readonly [number, number, number, number];
  thetaOffset: number;
  fovy: number;
  near: number;
  far: number;
};
type Legacy3DConfig = {
  cameraState: Partial<LegacyCameraState>;
  checkedKeys: string[];
  clickToPublishPoseTopic: string;
  clickToPublishPointTopic: string;
  clickToPublishPoseEstimateTopic: string;
  clickToPublishPoseEstimateXDeviation: number;
  clickToPublishPoseEstimateYDeviation: number;
  clickToPublishPoseEstimateThetaDeviation: number;
  followMode?: "follow" | "follow-orientation" | "no-follow";
  followTf?: string;
};

function migrateLegacyToNew3DConfig(legacyConfig: Partial<Legacy3DConfig>): RendererConfig {
  return {
    followTf: legacyConfig.followTf,
    followMode:
      legacyConfig.followMode === "follow-orientation"
        ? "follow-pose"
        : legacyConfig.followMode === "follow"
          ? "follow-position"
          : "follow-none",
    cameraState: {
      ...DEFAULT_CAMERA_STATE,
      ...legacyConfig.cameraState,
      phi: ((legacyConfig.cameraState?.phi ?? Math.PI / 3) * 180) / Math.PI,
      thetaOffset: ((legacyConfig.cameraState?.thetaOffset ?? 0) * 180) / Math.PI,
      fovy: ((legacyConfig.cameraState?.fovy ?? Math.PI / 4) * 180) / Math.PI,
    },
    publish: {
      type: "point",
      poseTopic: legacyConfig.clickToPublishPoseTopic ?? DEFAULT_PUBLISH_SETTINGS.poseTopic,
      pointTopic: legacyConfig.clickToPublishPointTopic ?? DEFAULT_PUBLISH_SETTINGS.pointTopic,
      poseEstimateTopic:
        legacyConfig.clickToPublishPoseEstimateTopic ?? DEFAULT_PUBLISH_SETTINGS.poseEstimateTopic,
      poseEstimateXDeviation:
        legacyConfig.clickToPublishPoseEstimateXDeviation ??
        DEFAULT_PUBLISH_SETTINGS.poseEstimateXDeviation,
      poseEstimateYDeviation:
        legacyConfig.clickToPublishPoseEstimateYDeviation ??
        DEFAULT_PUBLISH_SETTINGS.poseEstimateYDeviation,
      poseEstimateThetaDeviation:
        legacyConfig.clickToPublishPoseEstimateThetaDeviation ??
        DEFAULT_PUBLISH_SETTINGS.poseEstimateThetaDeviation,
    },
    topics: Object.fromEntries(
      filterMap(legacyConfig.checkedKeys ?? [], (key) =>
        key.startsWith("t:") ? [key.substring("t:".length), { visible: true }] : undefined,
      ),
    ),
    scene: {},
    transforms: {},
    layers: {},
    imageMode: {},
  };
}

function shouldInjectEgoVehicle(config: Partial<RendererConfig>): boolean {
  return Object.keys(config.topics ?? {}).some((topic) => AUTODRIVE_3D_TOPICS.has(topic));
}

function hasEgoVehicleLayer(config: Partial<RendererConfig>): boolean {
  return Object.values(config.layers ?? {}).some((layer) => layer?.layerId === EGO_VEHICLE_LAYER_ID);
}

function removeEgoVehicleLayers(layers: RendererConfig["layers"]): RendererConfig["layers"] {
  return Object.fromEntries(
    Object.entries(layers).filter(([, layer]) => layer?.layerId !== EGO_VEHICLE_LAYER_ID),
  );
}

function removeTopic(topics: RendererConfig["topics"], topicName: string): RendererConfig["topics"] {
  return Object.fromEntries(Object.entries(topics).filter(([name]) => name !== topicName));
}

function migrateExisting3DConfig(config: Partial<RendererConfig>): Partial<RendererConfig> {
  if (!shouldInjectEgoVehicle(config) && !hasEgoVehicleLayer(config)) {
    return config;
  }

  const topics = config.topics ?? {};
  const layers = removeEgoVehicleLayers(config.layers ?? {});
  const legacyEgoTopicConfig = topics[LEGACY_EGO_MODEL_TOPIC];
  const egoTopicConfig = topics[EGO_MODEL_TOPIC];
  const nextTopics = removeTopic(topics, LEGACY_EGO_MODEL_TOPIC);

  return {
    ...config,
    topics: {
      ...nextTopics,
      [EGO_MODEL_TOPIC]: {
        ...legacyEgoTopicConfig,
        ...egoTopicConfig,
        visible: true,
      },
    },
    layers,
  };
}

/** 迁移Legacy To New3 D Panels */
export function migrateLegacyToNew3DPanels(layoutData: LayoutData): LayoutData {
  if (layoutData.layout == undefined) {
    return layoutData;
  }

  const legacy3DPanels = getAllPanelIds(layoutData.layout, layoutData.configById).filter(
    (id) => getPanelTypeFromId(id) === "3D Panel",
  );
  let newState = layoutData;
  for (const id of legacy3DPanels) {
    const legacyConfig = layoutData.configById[id] as Legacy3DConfig | undefined;
    if (legacyConfig != undefined) {
      newState = replacePanel(
        newState,
        id,
        getPanelIdForType("3D"),
        migrateLegacyToNew3DConfig(legacyConfig),
      );
    }
  }

  const layout = newState.layout;
  if (layout == undefined) {
    return newState;
  }

  const threeDPanels = getAllPanelIds(layout, newState.configById).filter(
    (id) => getPanelTypeFromId(id) === "3D",
  );
  for (const id of threeDPanels) {
    const config = newState.configById[id] as Partial<RendererConfig> | undefined;
    if (config == undefined) {
      continue;
    }

    const migratedConfig = migrateExisting3DConfig(config);
    if (migratedConfig !== config) {
      newState = {
        ...newState,
        configById: {
          ...newState.configById,
          [id]: migratedConfig,
        },
      };
    }
  }
  return newState;
}
