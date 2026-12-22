// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import {
  findSensorParamsCameraIntrinsicForTopic,
  getCameraInfoTopicForImageTopic,
  getFrameIdFromCameraInfoTopic,
  getSensorParamsSubscriptions,
  isLikelySensorParamsTopic,
  selectPrimarySensorParamsTopicName,
} from "./sensorParams";

describe("sensorParams util", () => {
  it("maps image topics to standard camera_info aliases", () => {
    expect(getCameraInfoTopicForImageTopic("/data_interface/sensor/front_long_camera/image_jpg")).toBe(
      "/data_interface/sensor/front_long_camera/camera_info",
    );
    expect(
      getCameraInfoTopicForImageTopic(
        "/data_interface/sensor/front_long_camera/image_h265compressed",
      ),
    ).toBe("/data_interface/sensor/front_long_camera/camera_info");
  });

  it("extracts frame ids from derived camera info topics", () => {
    expect(
      getFrameIdFromCameraInfoTopic("/data_interface/sensor/front_long_camera/camera_info"),
    ).toBe("front_long_camera");
  });

  it("selects the primary sensorparams topic and builds cache subscriptions", () => {
    const topics = [
      { name: "/foo", schemaName: "std_msgs/String" },
      { name: "/sensorparams", schemaName: "calibration_msgs.msg.TransForms" },
      {
        name: "/data_interface/sensor/front_long_camera/camera_info",
        schemaName: "calibration_msgs.msg.TransForms",
        aliasedFromName: "/sensorparams",
      },
    ];

    expect(selectPrimarySensorParamsTopicName(topics)).toBe("/sensorparams");
    expect(getSensorParamsSubscriptions(topics)).toEqual([
      { topic: "/sensorparams", preloadType: "full" },
    ]);
  });

  it("matches alias topics back to the correct camera intrinsics", () => {
    expect(
      findSensorParamsCameraIntrinsicForTopic(
        {
          camera_intrinsics: [
            { frame_id: "front_long_camera", fx: 1 },
            { frame_id: "front_wide_camera", fx: 2 },
          ],
        },
        "/data_interface/sensor/front_long_camera/camera_info",
      )?.fx,
    ).toBe(1);
  });

  it("detects sensorparams topics by name and schema", () => {
    expect(
      isLikelySensorParamsTopic({
        name: "/sensorparams",
        schemaName: "",
        convertibleTo: undefined,
      }),
    ).toBe(true);
    expect(
      isLikelySensorParamsTopic({
        name: "/data_interface/sensor/front_long_camera/camera_info",
        schemaName: "calibration_msgs.msg.TransForms",
        convertibleTo: undefined,
      }),
    ).toBe(true);
  });
});
