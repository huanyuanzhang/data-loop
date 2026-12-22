// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { MessageEvent } from "@lichtblick/suite";

export type Board = "main" | "slave";
export type BoardMode = Board;

export const DEFAULT_BOARD_MODE: BoardMode = "main";

let currentBoardMode: BoardMode = DEFAULT_BOARD_MODE;
const boardModeListeners = new Set<() => void>();

export function getBoardMode(): BoardMode {
  return currentBoardMode;
}

export function setBoardMode(mode: BoardMode): void {
  if (currentBoardMode === mode) {
    return;
  }
  currentBoardMode = mode;
  for (const listener of boardModeListeners) {
    listener();
  }
}

export function subscribeBoardMode(listener: () => void): () => void {
  boardModeListeners.add(listener);
  return () => {
    boardModeListeners.delete(listener);
  };
}

export function normalizeBoardMode(value: string | undefined): BoardMode {
  return value === "slave" ? value : DEFAULT_BOARD_MODE;
}

export function activeBoards(mode: BoardMode): readonly Board[] {
  return [mode];
}

const SHARED_TOPICS = new Set([
  "/data_interface/sensor/front_long_lidar/pointcloud",
  "/data_interface/sensor/left_lidar/pointcloud",
  "/data_interface/sensor/right_lidar/pointcloud",
  "/gps_data_flag",
  "/hmi/vehicle_config",
  "/localization/inner/debugeskf",
  "/master_proxy_resmon",
  "/mcu_data_source/gga",
  "/perception/em/inner/lidar_trailer_detection",
  "/perception/em/inner/occ_points",
  "/perception/em/inner/occ_polygons",
  "/perception/em/occ_polygons",
  "/perception/nn/lod",
  "/psc/state_output",
  "/record_cmd",
  "/sensorparam",
  "/SERVICE/GetDescriptor_REQ",
  "/soft/master_heartbeat",
  "/software_error_slave",
  "/vehicle_data_flag",
]);

const SLAVE_TOPIC_OVERRIDES: Readonly<Record<string, string>> = {
  "/app_version": "/slave/app_version",
  "/data_interface/chassis/chassis_info": "/slave/data_interface/chassis/chassis_info",
  "/data_interface/chassis/vehicle_body": "/slave/data_interface/chassis/vehicle_body",
  "/data_interface/sensor/front_4d_radar": "/slave/data_interface/sensor/front_4d_radar",
  "/data_interface/sensor/front_radar": "/slave/data_interface/sensor/front_radar",
  "/data_interface/sensor/gps_data": "/slave/data_interface/sensor/gps_data",
  "/data_interface/sensor/imu_data": "/slave/data_interface/sensor/imu_data",
  "/data_interface/sensor/ins_data": "/slave/data_interface/sensor/ins_data",
  "/data_interface/sensor/leftfront_radar": "/slave/data_interface/sensor/leftfront_radar",
  "/data_interface/sensor/leftrear_radar": "/slave/data_interface/sensor/leftrear_radar",
  "/data_interface/sensor/rightfront_radar": "/slave/data_interface/sensor/rightfront_radar",
  "/data_interface/sensor/rightrear_radar": "/slave/data_interface/sensor/rightrear_radar",
  "/diagnosis_output": "/slave/diagnosis_output",
  "/gps_offset_data": "/slave/gps_offset_data",
  "/imu_data_flag": "/slave/imu_data_flag",
  "/imu_offset_data": "/slave/imu_offset_data",
  "/ins_offset_data": "/slave/ins_offset_data",
  "/localization/output": "/slave/localization/output",
  "/mcu_data_source/radar": "/slave/mcu_data_source/radar",
  "/perception/em/inner/obstacles": "/slave/perception/em/inner/obstacles",
  "/perception/em/obstacles": "/slave/perception/em/obstacles",
  "/perception/em/prediction": "/slave/perception/em/prediction",
  "/perception/em/predictionleadervehicle": "/slave/perception/em/predictionleadervehicle",
  "/perception/em/safety_related_obstacles": "/slave/perception/em/safety_related_obstacles",
  "/pnc/control": "/slave/pnc/control",
  "/pnc/control_debug": "/slave/pnc/control_debug",
  "/pnc/planning": "/slave/pnc/planning",
  "/pnc/ref_lines": "/slave/pnc/ref_lines",
  "/pnc/safety_control": "/slave/pnc/safety_control",
  "/pnc/safety_guardian": "/slave/pnc/safety_guardian",
  "/pnc/safety_monitor": "/slave/pnc/safety_monitor",
  "/soft/slave_heartbeat": "/slave/soft/slave_heartbeat",
  "/soft/slave_heartbeat_output": "/slave/soft/slave_heartbeat_output",
};

const MAIN_BOARD_TOPICS = new Set(Object.keys(SLAVE_TOPIC_OVERRIDES));
const SLAVE_BOARD_TOPICS = new Set(Object.values(SLAVE_TOPIC_OVERRIDES));
const BOARD_VISIBILITY_TOPIC_PAIRS = [...Object.entries(SLAVE_TOPIC_OVERRIDES)] as const;

type TopicVisibilitySettings = { visible?: boolean };

export function switchBoardTopicVisibility<T extends TopicVisibilitySettings>(
  topics: Readonly<Record<string, T | undefined>>,
  targetBoard: Board,
): Record<string, T | undefined> {
  const next = { ...topics };
  for (const [mainTopic, slaveTopic] of BOARD_VISIBILITY_TOPIC_PAIRS) {
    const sourceTopic = targetBoard === "main" ? slaveTopic : mainTopic;
    const targetTopic = targetBoard === "main" ? mainTopic : slaveTopic;
    const sourceConfig = next[sourceTopic];
    const targetConfig = next[targetTopic];
    if (sourceConfig == undefined && targetConfig == undefined) {
      continue;
    }
    const shouldShowTarget = sourceConfig?.visible === true || targetConfig?.visible === true;
    if (sourceConfig != undefined) {
      next[sourceTopic] = { ...sourceConfig, visible: false };
    }
    if (targetConfig != undefined || shouldShowTarget) {
      next[targetTopic] = { ...(targetConfig ?? ({} as T)), visible: shouldShowTarget };
    }
  }
  return next;
}

export function isTopicEnabledForBoardMode(topic: string, mode: BoardMode): boolean {
  if (SHARED_TOPICS.has(topic)) {
    return true;
  }
  if (mode === "main") {
    return !SLAVE_BOARD_TOPICS.has(topic);
  }
  return !MAIN_BOARD_TOPICS.has(topic);
}

export function resolveBoardTopic(canonicalTopic: string, board: Board): string | undefined {
  if (board === "main") {
    return canonicalTopic;
  }
  return (
    SLAVE_TOPIC_OVERRIDES[canonicalTopic] ??
    (SHARED_TOPICS.has(canonicalTopic) ? canonicalTopic : undefined)
  );
}

export function resolveBoardTopics(canonicalTopics: readonly string[], mode: BoardMode): string[] {
  const result = new Set<string>();
  for (const board of activeBoards(mode)) {
    for (const canonicalTopic of canonicalTopics) {
      const sourceTopic = resolveBoardTopic(canonicalTopic, board);
      if (sourceTopic != undefined) {
        result.add(sourceTopic);
      }
    }
  }
  return [...result];
}

/** Resolve a user-configured topic when it is known to be board-aware.
 * Unknown topics are preserved because an explicit message path is itself the user's source choice.
 */
export function resolveConfiguredTopic(topic: string, board: Board): string {
  return resolveBoardTopic(topic, board) ?? topic;
}

export function projectMessagesForBoard(
  messagesByTopic: Readonly<Record<string, MessageEvent>>,
  canonicalTopics: readonly string[],
  board: Board,
): Record<string, MessageEvent> {
  const projected: Record<string, MessageEvent> = {};
  for (const canonicalTopic of canonicalTopics) {
    const sourceTopic = resolveBoardTopic(canonicalTopic, board);
    const event = sourceTopic != undefined ? messagesByTopic[sourceTopic] : undefined;
    if (event != undefined) {
      projected[canonicalTopic] = event;
    }
  }
  return projected;
}
