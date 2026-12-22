// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

/** FRAME_TRANSFORM_DATATYPES 组件 */
export const FRAME_TRANSFORM_DATATYPES = new Set<string>();
addFoxgloveSchema(FRAME_TRANSFORM_DATATYPES, "foxglove.FrameTransform");

/** FRAME_TRANSFORMS_DATATYPES 组件 */
export const FRAME_TRANSFORMS_DATATYPES = new Set<string>();
addFoxgloveSchema(FRAME_TRANSFORMS_DATATYPES, "foxglove.FrameTransforms");

/** POINTCLOUD_DATATYPES 组件 */
export const POINTCLOUD_DATATYPES = new Set<string>();
addFoxgloveSchema(POINTCLOUD_DATATYPES, "foxglove.PointCloud");

/** LASERSCAN_DATATYPES 组件 */
export const LASERSCAN_DATATYPES = new Set<string>();
addFoxgloveSchema(LASERSCAN_DATATYPES, "foxglove.LaserScan");

/** RAW_IMAGE_DATATYPES 组件 */
export const RAW_IMAGE_DATATYPES = new Set<string>();
addFoxgloveSchema(RAW_IMAGE_DATATYPES, "foxglove.RawImage");

/** COMPRESSED_IMAGE_DATATYPES 组件 */
export const COMPRESSED_IMAGE_DATATYPES = new Set<string>();
addFoxgloveSchema(COMPRESSED_IMAGE_DATATYPES, "foxglove.CompressedImage");

/** COMPRESSED_VIDEO_DATATYPES 组件 */
export const COMPRESSED_VIDEO_DATATYPES = new Set<string>();
addFoxgloveSchema(COMPRESSED_VIDEO_DATATYPES, "foxglove.CompressedVideo");

/** CAMERA_CALIBRATION_DATATYPES 组件 */
export const CAMERA_CALIBRATION_DATATYPES = new Set<string>();
addFoxgloveSchema(CAMERA_CALIBRATION_DATATYPES, "foxglove.CameraCalibration");

/** SCENE_UPDATE_DATATYPES 组件 */
export const SCENE_UPDATE_DATATYPES = new Set<string>();
addFoxgloveSchema(SCENE_UPDATE_DATATYPES, "foxglove.SceneUpdate");

/** POSE_IN_FRAME_DATATYPES 组件 */
export const POSE_IN_FRAME_DATATYPES = new Set<string>();
addFoxgloveSchema(POSE_IN_FRAME_DATATYPES, "foxglove.PoseInFrame");

/** POSES_IN_FRAME_DATATYPES 组件 */
export const POSES_IN_FRAME_DATATYPES = new Set<string>();
addFoxgloveSchema(POSES_IN_FRAME_DATATYPES, "foxglove.PosesInFrame");

/** GRID_DATATYPES 组件 */
export const GRID_DATATYPES = new Set<string>();
addFoxgloveSchema(GRID_DATATYPES, "foxglove.Grid");

/** IMAGE_ANNOTATIONS_DATATYPES 组件 */
export const IMAGE_ANNOTATIONS_DATATYPES = new Set<string>();
addFoxgloveSchema(IMAGE_ANNOTATIONS_DATATYPES, "foxglove.ImageAnnotations");

// Expand single Foxglove schema name into variations for ROS1, ROS2, and IDL and add
// them to output set.
/** add Foxglove Schema */
export function addFoxgloveSchema(output: Set<string>, dataType: string): Set<string> {
  // 添加 Foxglove json, protobuf, and flatbuffer variation: foxglove.PointCloud
  output.add(dataType);

  const parts = dataType.split(".");
  if (parts.length < 2) {
    throw new Error(`Invalid Foxglove schema: ${dataType}`);
  }
  const leaf = parts.slice(1).join("/");

  // 添加 ROS1 variation: foxglove_msgs/PointCloud
  output.add(`foxglove_msgs/${leaf}`);

  // 添加 ROS2 variation: foxglove_msgs/msg/PointCloud
  output.add(`foxglove_msgs/msg/${leaf}`);

  // 添加 IDL variation: foxglove::PointCloud
  output.add(`foxglove::${leaf}`);

  return output;
}
