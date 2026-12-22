// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { CompressedImage, RawImage } from "@foxglove/schemas";

import { Time } from "@lichtblick/rostime";
import { CAMERA_CALIBRATION_DATATYPES } from "@lichtblick/suite-base/panels/ThreeDeeRender/foxglove";

import {
  Image as RosImage,
  CompressedImage as RosCompressedImage,
  CAMERA_INFO_DATATYPES,
} from "../../ros";

/** ALL_CAMERA_INFO_SCHEMAS 组件 */
export const ALL_CAMERA_INFO_SCHEMAS = new Set([
  ...CAMERA_INFO_DATATYPES,
  ...CAMERA_CALIBRATION_DATATYPES,
]);

/** 注意： 移除 this definition once it is available in @foxglove/schemas */
export type CompressedVideo = {
  timestamp: Time;
  frame_id: string;
  data: Uint8Array;
  format: string;
};

/** CompressedImageTypes 类型 */
export type CompressedImageTypes = RosCompressedImage | CompressedImage;

/** AnyImage 类型 */
export type AnyImage = RosImage | RosCompressedImage | RawImage | CompressedImage | CompressedVideo;

/** 获取Frame ID From Image */
export function getFrameIdFromImage(image: AnyImage): string {
  if ("header" in image) {
    return image.header.frame_id;
  } else {
    return image.frame_id;
  }
}

/** 获取Timestamp From Image */
export function getTimestampFromImage(image: AnyImage): Time {
  if ("header" in image) {
    return image.header.stamp;
  } else {
    return image.timestamp;
  }
}
