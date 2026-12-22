// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { RegisterMessageConverterArgs } from "@lichtblick/suite";
import { getEffectiveEventTime } from "@lichtblick/suite-base/util/messageTime";
import {
  SensorParamsCameraIntrinsic,
  findSensorParamsCameraIntrinsicForTopic,
} from "@lichtblick/suite-base/util/sensorParams";

type CameraInfoMessage = {
  header: {
    frame_id: string;
    stamp: { sec: number; nsec: number };
  };
  height: number;
  width: number;
  distortion_model: string;
  D: number[];
  K: number[];
  R: number[];
  P: number[];
  binning_x: number;
  binning_y: number;
  roi: {
    x_offset: number;
    y_offset: number;
    height: number;
    width: number;
    do_rectify: boolean;
  };
  xi?: number;
};

function toDistortionModel(
  cameraModel: string | undefined,
  distortion: readonly number[],
  xi: number | undefined,
): string {
  switch (cameraModel?.toUpperCase()) {
    case "PINHOLE":
      return distortion.length > 5 ? "rational_polynomial" : "plumb_bob";
    case "EQUIDISTANT":
      return "equidistant";
    case "MEI":
      return xi != undefined && xi !== 0 ? "mei" : "plumb_bob";
    default:
      return cameraModel?.toLowerCase() ?? "";
  }
}

function toCameraInfo(
  entry: SensorParamsCameraIntrinsic,
  stamp: { sec: number; nsec: number },
): CameraInfoMessage | undefined {
  const frameId = entry.frame_id;
  if (!frameId) {
    return;
  }

  const fx = entry.fx ?? 0;
  const fy = entry.fy ?? 0;
  const cx = entry.cx ?? 0;
  const cy = entry.cy ?? 0;
  const distortion = [...(entry.distortion ?? [])];

  return {
    header: { frame_id: frameId, stamp },
    width: entry.image_width ?? 0,
    height: entry.image_height ?? 0,
    distortion_model: toDistortionModel(entry.camera_model, distortion, entry.xi),
    D: distortion,
    K: [fx, 0, cx, 0, fy, cy, 0, 0, 1],
    R: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    P: [fx, 0, cx, 0, 0, fy, cy, 0, 0, 0, 1, 0],
    binning_x: 0,
    binning_y: 0,
    roi: { x_offset: 0, y_offset: 0, height: 0, width: 0, do_rectify: false },
    xi: entry.xi,
  };
}

export const sensorParamsCameraInfoConverter: RegisterMessageConverterArgs<unknown> = {
  fromSchemaName: "calibration_msgs.msg.TransForms",
  toSchemaName: "sensor_msgs/CameraInfo",
  supportsLatestPerRenderTick: true,
  converter(message: unknown, event) {
    const intrinsic = findSensorParamsCameraIntrinsicForTopic(message, event.topic);
    if (!intrinsic) {
      return;
    }

    return toCameraInfo(intrinsic, getEffectiveEventTime(event));
  },
};
