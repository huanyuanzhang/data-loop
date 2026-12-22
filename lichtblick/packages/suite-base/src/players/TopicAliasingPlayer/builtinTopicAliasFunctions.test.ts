// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { builtinTopicAliasFunctions } from "./builtinTopicAliasFunctions";

describe("builtinTopicAliasFunctions", () => {
  it("derives one camera_info alias per camera path from sensorparams", () => {
    const aliases = builtinTopicAliasFunctions[0]!.aliasFunction({
      topics: [
        { name: "/sensorparams", schemaName: "calibration_msgs.msg.TransForms" },
        {
          name: "/data_interface/sensor/front_long_camera/image_jpg",
          schemaName: "sensor_msgs/CompressedImage",
        },
        {
          name: "/data_interface/sensor/front_long_camera/image_h265compressed",
          schemaName: "foxglove.CompressedVideo",
        },
        {
          name: "/data_interface/sensor/front_wide_camera/image_jpg",
          schemaName: "sensor_msgs/CompressedImage",
        },
      ],
      globalVariables: {},
    });

    expect(aliases).toEqual([
      {
        sourceTopicName: "/sensorparams",
        name: "/data_interface/sensor/front_long_camera/camera_info",
      },
      {
        sourceTopicName: "/sensorparams",
        name: "/data_interface/sensor/front_wide_camera/camera_info",
      },
    ]);
  });
});
