// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import * as _ from "lodash-es";

import { filterMap } from "@lichtblick/den/collection";
import { SettingsTreeFields, SettingsTreeNodes, Topic } from "@lichtblick/suite";

import { BMapConfig } from "./types";

export type { BMapConfig };

/** 内置轨迹颜色列表 */
export const TRACK_COLORS = [
  "#4e80ee",
  "#e86452",
  "#54c568",
  "#f5a623",
  "#9b59b6",
  "#1abc9c",
];

/** 支持的 schema 列表（Map 面板 converter 输出的目标 schema） */
const SUPPORTED_SCHEMAS = new Set([
  "foxglove.LocationFix",
  "foxglove::LocationFix",
  "foxglove_msgs/LocationFix",
  "foxglove_msgs/msg/LocationFix",
  "sensor_msgs/NavSatFix",
  "sensor_msgs/msg/NavSatFix",
  "ros.sensor_msgs.NavSatFix",
]);

export function isSupportedSchema(schemaName: string): boolean {
  return SUPPORTED_SCHEMAS.has(schemaName);
}

/** 判断 topic 是否启用：优先用正向列表 enabledTopics，回退到负向 disabledTopics */
function isTopicEnabled(config: BMapConfig, topicName: string): boolean {
  if (config.enabledTopics && config.enabledTopics.length > 0) {
    return config.enabledTopics.includes(topicName);
  }
  return !config.disabledTopics.includes(topicName);
}

/** 构建面板设置树 */
export function buildSettingsTree(
  config: BMapConfig,
  eligibleTopics: Omit<Topic, "datatype">[],
): SettingsTreeNodes {
  const topics: SettingsTreeNodes = _.transform(
    eligibleTopics,
    (result, topic) => {
      result[topic.name] = {
        label: topic.name,
        fields: {
          enabled: {
            label: "Enabled",
            input: "boolean",
            value: isTopicEnabled(config, topic.name),
          },
        },
      };
    },
    {} as SettingsTreeNodes,
  );

  const followTopicOptions = [
    { label: "Off", value: "" },
    ...filterMap(eligibleTopics, (topic) =>
      isTopicEnabled(config, topic.name)
        ? { label: topic.name, value: topic.name }
        : undefined,
    ),
  ];

  const generalSettings: SettingsTreeFields = {
    followTopic: {
      label: "Follow topic",
      input: "select",
      value: config.followTopic,
      options: followTopicOptions,
    },
  };

  return {
    general: {
      label: "General",
      fields: generalSettings,
    },
    topics: {
      label: "Topics",
      children: topics,
    },
  };
}
