// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { TopicAliasFunction } from "@lichtblick/suite";
import {
  getCameraInfoTopicForImageTopic,
  selectPrimarySensorParamsTopicName,
} from "@lichtblick/suite-base/util/sensorParams";

import { TopicAliasFunctions } from "./TopicAliasingPlayer";

const sensorParamsCameraInfoAliasFunction: TopicAliasFunction = ({ topics }) => {
  const sourceTopicName = selectPrimarySensorParamsTopicName(topics);
  if (!sourceTopicName) {
    return [];
  }

  return Array.from(
    new Set(
      topics
        .map((topic) => getCameraInfoTopicForImageTopic(topic.name))
        .filter((topicName): topicName is string => topicName != undefined),
    ),
  )
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ sourceTopicName, name }));
};

export const builtinTopicAliasFunctions: TopicAliasFunctions = [
  {
    extensionId: "builtin.sensorparams-camera-info",
    aliasFunction: sensorParamsCameraInfoAliasFunction,
  },
];
