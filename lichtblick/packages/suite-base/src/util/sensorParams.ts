// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { Topic as SuiteTopic } from "@lichtblick/suite";
import type { SubscribePayload, Topic as PlayerTopic } from "@lichtblick/suite-base/players/types";

type Obj = Record<string, unknown>;

const SENSOR_PARAMS_TOPIC_PATTERN = /(?:^|[/_.:-])sensorparams?(?:$|[/_.:-])/i;
const IMAGE_TOPIC_SUFFIX_PATTERN = /\/image(?:[^/]*)$/i;

export const SENSOR_PARAMS_DATATYPES = new Set<string>(["calibration_msgs.msg.TransForms"]);

export type SensorParamsCameraIntrinsic = {
  frame_id?: string;
  distortion?: number[];
  fx?: number;
  fy?: number;
  cx?: number;
  cy?: number;
  xi?: number;
  image_width?: number;
  image_height?: number;
  camera_model?: string;
};

function isObject(value: unknown): value is Obj {
  return typeof value === "object" && value != undefined;
}

export function isSensorParamsMessage(
  message: unknown,
): message is Obj & { camera_intrinsics: unknown[] } {
  return isObject(message) && Array.isArray(message.camera_intrinsics);
}

export function getSensorParamsCameraIntrinsics(message: unknown): SensorParamsCameraIntrinsic[] {
  if (!isSensorParamsMessage(message)) {
    return [];
  }

  return message.camera_intrinsics.filter(
    (entry): entry is SensorParamsCameraIntrinsic => isObject(entry),
  );
}

export function isLikelySensorParamsTopicName(topicName: string): boolean {
  return SENSOR_PARAMS_TOPIC_PATTERN.test(topicName);
}

export function isLikelySensorParamsTopic(
  topic: Pick<SuiteTopic, "name" | "schemaName" | "convertibleTo">,
): boolean {
  return (
    isLikelySensorParamsTopicName(topic.name) ||
    SENSOR_PARAMS_DATATYPES.has(topic.schemaName) ||
    (topic.convertibleTo?.some((schemaName) => SENSOR_PARAMS_DATATYPES.has(schemaName)) ?? false)
  );
}

export function isLikelySensorParamsSourceTopic(
  topic: Pick<PlayerTopic, "name" | "schemaName" | "aliasedFromName">,
): boolean {
  return (
    topic.aliasedFromName == undefined &&
    (isLikelySensorParamsTopicName(topic.name) ||
      SENSOR_PARAMS_DATATYPES.has(topic.schemaName ?? ""))
  );
}

export function selectPrimarySensorParamsTopicName(
  topics: readonly { name: string; schemaName?: string }[],
): string | undefined {
  const candidates = topics
    .filter((topic) =>
      isLikelySensorParamsTopic({
        name: topic.name,
        schemaName: topic.schemaName ?? "",
        convertibleTo: undefined,
      }),
    )
    .sort((a, b) => {
      const aExact = a.name === "/sensorparams" ? 0 : 1;
      const bExact = b.name === "/sensorparams" ? 0 : 1;
      if (aExact !== bExact) {
        return aExact - bExact;
      }
      if (a.name.length !== b.name.length) {
        return a.name.length - b.name.length;
      }
      return a.name.localeCompare(b.name);
    });

  return candidates[0]?.name;
}

export function getCameraInfoTopicForImageTopic(imageTopic: string): string | undefined {
  if (!IMAGE_TOPIC_SUFFIX_PATTERN.test(imageTopic)) {
    return;
  }
  return imageTopic.replace(IMAGE_TOPIC_SUFFIX_PATTERN, "/camera_info");
}

export function getFrameIdFromCameraInfoTopic(topic: string): string | undefined {
  const segments = topic.split("/").filter(Boolean);
  const cameraInfoIndex = segments.findIndex((segment) => segment.toLowerCase() === "camera_info");
  if (cameraInfoIndex <= 0) {
    return;
  }
  return segments[cameraInfoIndex - 1];
}

export function findSensorParamsCameraIntrinsicForFrame(
  message: unknown,
  frameId: string | undefined,
): SensorParamsCameraIntrinsic | undefined {
  if (!frameId) {
    return;
  }

  return getSensorParamsCameraIntrinsics(message).find((entry) => entry.frame_id === frameId);
}

export function findSensorParamsCameraIntrinsicForTopic(
  message: unknown,
  topic: string,
): SensorParamsCameraIntrinsic | undefined {
  return findSensorParamsCameraIntrinsicForFrame(message, getFrameIdFromCameraInfoTopic(topic));
}

export function getSensorParamsSubscriptions(
  topics: readonly Pick<PlayerTopic, "name" | "schemaName" | "aliasedFromName">[],
): SubscribePayload[] {
  return Array.from(
    new Set(
      topics
        .filter(isLikelySensorParamsSourceTopic)
        .map((topic) => topic.name)
        .sort((a, b) => a.localeCompare(b)),
    ),
  ).map((topic) => ({
    topic,
    preloadType: "full",
  }));
}
