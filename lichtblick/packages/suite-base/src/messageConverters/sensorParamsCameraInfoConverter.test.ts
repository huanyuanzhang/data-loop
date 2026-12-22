// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { sensorParamsCameraInfoConverter } from "./sensorParamsCameraInfoConverter";

describe("sensorParamsCameraInfoConverter", () => {
  it("converts aliased camera_info topics into ROS CameraInfo", () => {
    const result = sensorParamsCameraInfoConverter.converter(
      {
        camera_intrinsics: [
          {
            frame_id: "front_long_camera",
            fx: 7300.5,
            fy: 7300.5,
            cx: 1918.1,
            cy: 1080.4,
            distortion: [1, 2, 3, 4, 5, 6],
            image_width: 3840,
            image_height: 2160,
            camera_model: "PINHOLE",
          },
        ],
      },
      {
        topic: "/data_interface/sensor/front_long_camera/camera_info",
        schemaName: "calibration_msgs.msg.TransForms",
        receiveTime: { sec: 12, nsec: 34 },
        message: undefined,
        sizeInBytes: 0,
      },
    ) as {
      header: { frame_id: string; stamp: { sec: number; nsec: number } };
      width: number;
      height: number;
      distortion_model: string;
      D: number[];
      K: number[];
    };

    expect(result).toMatchObject({
      header: {
        frame_id: "front_long_camera",
        stamp: { sec: 12, nsec: 34 },
      },
      width: 3840,
      height: 2160,
      distortion_model: "rational_polynomial",
      D: [1, 2, 3, 4, 5, 6],
      K: [7300.5, 0, 1918.1, 0, 7300.5, 1080.4, 0, 0, 1],
    });
  });

  it("skips the raw sensorparams topic", () => {
    expect(
      sensorParamsCameraInfoConverter.converter(
        {
          camera_intrinsics: [{ frame_id: "front_long_camera", fx: 1 }],
        },
        {
          topic: "/sensorparams",
          schemaName: "calibration_msgs.msg.TransForms",
          receiveTime: { sec: 1, nsec: 2 },
          message: undefined,
          sizeInBytes: 0,
        },
      ),
    ).toBeUndefined();
  });
});
