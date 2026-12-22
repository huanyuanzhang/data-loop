// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { Topic } from "@lichtblick/suite";

import { CAMERA_CALIBRATION_DATATYPES } from "./foxglove";
import { CAMERA_INFO_DATATYPES } from "./ros";
import { isStaleTopicMessage, STALE_TOPIC_TIMEOUT_NS } from "./staleTopics";

describe("isStaleTopicMessage", () => {
  const dynamicTopic = {
    name: "/perception/objects",
    schemaName: "foxglove.SceneUpdate",
  } as Topic;

  it("marks non-config topics stale after one second", () => {
    expect(
      isStaleTopicMessage({
        currentTime: STALE_TOPIC_TIMEOUT_NS + 1n,
        receiveTime: 0n,
        topicName: dynamicTopic.name,
        topicsByName: new Map([[dynamicTopic.name, dynamicTopic]]),
      }),
    ).toBe(true);
  });

  it("keeps config-like topics visible after one second", () => {
    expect(
      isStaleTopicMessage({
        currentTime: STALE_TOPIC_TIMEOUT_NS + 1n,
        receiveTime: 0n,
        topicName: "/sensorparams/front_lidar",
        topicsByName: new Map(),
      }),
    ).toBe(false);
  });

  it("keeps camera info topics visible after one second", () => {
    const schemaName = CAMERA_INFO_DATATYPES.values().next().value!;
    const topic = { name: "/camera/front/camera_info", schemaName } as Topic;

    expect(
      isStaleTopicMessage({
        currentTime: STALE_TOPIC_TIMEOUT_NS + 1n,
        receiveTime: 0n,
        topicName: topic.name,
        topicsByName: new Map([[topic.name, topic]]),
      }),
    ).toBe(false);
  });

  it("keeps calibration topics visible after one second", () => {
    const schemaName = CAMERA_CALIBRATION_DATATYPES.values().next().value!;
    const topic = { name: "/camera/front/calibration", schemaName } as Topic;

    expect(
      isStaleTopicMessage({
        currentTime: STALE_TOPIC_TIMEOUT_NS + 1n,
        receiveTime: 0n,
        topicName: topic.name,
        topicsByName: new Map([[topic.name, topic]]),
      }),
    ).toBe(false);
  });

  it("uses the registered low-rate period for copmm topics", () => {
    const topic = { name: "/platoon/copmm", schemaName: "platoon_control_msgs.msg.Copmm" } as Topic;
    const topicsByName = new Map([[topic.name, topic]]);
    expect(
      isStaleTopicMessage({
        currentTime: 1_500_000_000n,
        receiveTime: 0n,
        topicName: topic.name,
        topicsByName,
      }),
    ).toBe(false);
    expect(
      isStaleTopicMessage({
        currentTime: 2_000_000_001n,
        receiveTime: 0n,
        topicName: topic.name,
        topicsByName,
      }),
    ).toBe(true);
  });

  it("classifies the 1Hz PSC topic as low-rate so it does not flicker at the 1s boundary", () => {
    const topic = {
      name: "/psc/state_output",
      schemaName: "platoon_control_msgs.msg.PlatoonState",
    } as Topic;
    const topicsByName = new Map([[topic.name, topic]]);
    expect(
      isStaleTopicMessage({
        currentTime: 1_000_000_001n,
        receiveTime: 0n,
        topicName: topic.name,
        topicsByName,
      }),
    ).toBe(false);
    expect(
      isStaleTopicMessage({
        currentTime: 2_000_000_001n,
        receiveTime: 0n,
        topicName: topic.name,
        topicsByName,
      }),
    ).toBe(true);
  });
});
