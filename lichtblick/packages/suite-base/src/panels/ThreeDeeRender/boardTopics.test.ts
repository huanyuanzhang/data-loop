// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  resolveBoardTopic,
  resolveConfiguredTopic,
  switchBoardTopicVisibility,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/boardTopics";

describe("boardTopics", () => {
  it("uses the confirmed nested slave chassis path", () => {
    expect(resolveBoardTopic("/data_interface/chassis/chassis_info", "slave")).toBe(
      "/slave/data_interface/chassis/chassis_info",
    );
  });

  it("routes the front 4D radar through the active board", () => {
    expect(resolveBoardTopic("/data_interface/sensor/front_4d_radar", "main")).toBe(
      "/data_interface/sensor/front_4d_radar",
    );
    expect(resolveBoardTopic("/data_interface/sensor/front_4d_radar", "slave")).toBe(
      "/slave/data_interface/sensor/front_4d_radar",
    );
  });

  it.each([
    "/gps_data_flag",
    "/hmi/vehicle_config",
    "/localization/inner/debugeskf",
    "/master_proxy_resmon",
    "/perception/em/inner/occ_points",
    "/perception/em/inner/occ_polygons",
    "/perception/em/occ_polygons",
    "/sensorparam",
    "/vehicle_data_flag",
  ])("keeps shared topic %s unchanged in slave mode", (topic) => {
    expect(resolveBoardTopic(topic, "slave")).toBe(topic);
  });

  it("routes the slave-only imu data flag through its prefixed name", () => {
    expect(resolveBoardTopic("/imu_data_flag", "slave")).toBe("/slave/imu_data_flag");
  });

  it("does not treat the main safety selector as a slave fallback", () => {
    expect(resolveBoardTopic("/perception/em/safety_related_obstacles", "slave")).toBe(
      "/slave/perception/em/safety_related_obstacles",
    );
  });

  it("does not migrate visibility for a shared topic", () => {
    const topics = {
      "/hmi/vehicle_config": { visible: true },
      "/slave/hmi/vehicle_config": { visible: false },
    };

    expect(switchBoardTopicVisibility(topics, "slave")).toEqual(topics);
  });

  it("switches known configured paths but preserves explicitly configured unknown topics", () => {
    expect(resolveConfiguredTopic("/pnc/planning", "slave")).toBe("/slave/pnc/planning");
    expect(resolveConfiguredTopic("/custom/debug", "slave")).toBe("/custom/debug");
  });
});
