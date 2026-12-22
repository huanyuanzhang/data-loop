// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { Time } from "@lichtblick/rostime";

import type { Pose } from "./transforms";

/** Matrix3 类型 */
export type Matrix3 = [number, number, number, number, number, number, number, number, number];

// prettier-ignore
/** Matrix3x4 类型 */
export type Matrix3x4 = [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number
];

// prettier-ignore
/** Matrix6 类型 */
export type Matrix6 = [
  number, number, number, number, number, number,
  number, number, number, number, number, number,
  number, number, number, number, number, number,
  number, number, number, number, number, number,
  number, number, number, number, number, number,
  number, number, number, number, number, number,
];

/** MarkerType 枚举 */
export enum MarkerType {
  ARROW = 0,
  CUBE = 1,
  SPHERE = 2,
  CYLINDER = 3,
  LINE_STRIP = 4,
  LINE_LIST = 5,
  CUBE_LIST = 6,
  SPHERE_LIST = 7,
  POINTS = 8,
  TEXT_VIEW_FACING = 9,
  MESH_RESOURCE = 10,
  TRIANGLE_LIST = 11,
}

/** MarkerAction 枚举 */
export enum MarkerAction {
  ADD = 0,
  // eslint-disable-next-line @typescript-eslint/no-duplicate-enum-values
  MODIFY = 0,
  DELETE = 2,
  DELETEALL = 3,
}

/** PointFieldType 枚举 */
export enum PointFieldType {
  UNKNOWN = 0,
  INT8 = 1,
  UINT8 = 2,
  INT16 = 3,
  UINT16 = 4,
  INT32 = 5,
  UINT32 = 6,
  FLOAT32 = 7,
  FLOAT64 = 8,
}

/** RosTime 类型 */
export type RosTime = Time;

/** RosDuration 类型 */
export type RosDuration = RosTime;

/** Vector2 类型 */
export type Vector2 = {
  x: number;
  y: number;
};

/** Vector3 类型 */
export type Vector3 = {
  x: number;
  y: number;
  z: number;
};

/** Point 类型 */
export type Point = Vector3;
/** Point32 类型 */
export type Point32 = Vector3;

/** Quaternion 类型 */
export type Quaternion = {
  x: number;
  y: number;
  z: number;
  w: number;
};

/** ColorRGB 类型 */
export type ColorRGB = {
  r: number;
  g: number;
  b: number;
};

/** ColorRGBA 类型 */
export type ColorRGBA = {
  r: number;
  g: number;
  b: number;
  a: number;
};

/** PoseWithCovariance 类型 */
export type PoseWithCovariance = {
  pose: Pose;
  covariance: Matrix6;
};

/** Polygon 类型 */
export type Polygon = {
  points: Point32[];
};

/** Header 类型 */
export type Header = {
  frame_id: string;
  stamp: RosTime;
  seq?: number;
};

/** Transform 类型 */
export type Transform = {
  translation: Vector3;
  rotation: Quaternion;
};

/** TransformStamped 类型 */
export type TransformStamped = {
  header: Header;
  child_frame_id: string;
  transform: Transform;
};

/** TFMessage 类型 */
export type TFMessage = { transforms: TransformStamped[] };

/** Marker 类型 */
export type Marker = {
  header: Header;
  ns: string;
  id: number;
  type: number;
  action: number;
  pose: Pose;
  scale: Vector3;
  color: ColorRGBA;
  lifetime: RosDuration;
  frame_locked: boolean;
  points: Vector3[];
  colors: ColorRGBA[];
  text: string;
  scale_invariant?: boolean;
  /** Place the text's left edge just to the right of its marker position in screen space. */
  label_screen_right?: boolean;
  /** Optional alpha for glyph background pixels; zero produces transparent text surroundings. */
  label_background_alpha?: number;
  /** Additional screen-space offset in pixels for text markers. */
  label_screen_offset?: Vector2;
  /** Per-marker font size in metres when the scene uses world-sized labels. */
  label_world_font_size?: number;
  /** Per-marker font size in pixels when the scene uses screen-sized labels. */
  label_screen_font_size?: number;
  /** Explicit draw order for overlapping transparent text labels. */
  label_render_order?: number;
  mesh_resource: string;
  mesh_use_embedded_materials: boolean;
};

/** MarkerArray 类型 */
export type MarkerArray = {
  markers: Marker[];
};

/** PointField 类型 */
export type PointField = {
  name: string;
  offset: number;
  datatype: number;
  count: number;
};

/** PointCloud2 类型 */
export type PointCloud2 = {
  header: Header;
  height: number;
  width: number;
  fields: PointField[];
  is_bigendian: boolean;
  point_step: number;
  row_step: number;
  data: Uint8Array;
  is_dense: boolean;
};

/** LaserScan 类型 */
export type LaserScan = {
  header: Header;
  angle_min: number;
  angle_max: number;
  angle_increment: number;
  time_increment: number;
  scan_time: number;
  range_min: number;
  range_max: number;
  ranges: Float32Array;
  intensities: Float32Array;
};

/** MapMetaData 类型 */
export type MapMetaData = {
  map_load_time: RosTime;
  resolution: number;
  width: number;
  height: number;
  origin: Pose;
};

/** OccupancyGrid 类型 */
export type OccupancyGrid = {
  header: Header;
  info: MapMetaData;
  data: Int8Array | number[];
};

/** PoseStamped 类型 */
export type PoseStamped = {
  header: Header;
  pose: Pose;
};

/** PoseArray 类型 */
export type PoseArray = Readonly<{
  header: Header;
  poses: Pose[];
}>;

/** NavPath 类型 */
export type NavPath = Readonly<{
  header: Header;
  poses: PoseStamped[];
}>;

/** PolygonStamped 类型 */
export type PolygonStamped = {
  header: Header;
  polygon: Polygon;
};

/** PoseWithCovarianceStamped 类型 */
export type PoseWithCovarianceStamped = {
  header: Header;
  pose: PoseWithCovariance;
};

/** RegionOfInterest 类型 */
export type RegionOfInterest = {
  x_offset: number;
  y_offset: number;
  height: number;
  width: number;
  do_rectify: boolean;
};

/** CameraInfo 信息类型 */
export type CameraInfo = {
  header: Header;
  height: number;
  width: number;
  distortion_model: string;
  D: number[];
  K: Matrix3 | [];
  R: Matrix3 | [];
  P: Matrix3x4 | [];
  binning_x: number;
  binning_y: number;
  roi: RegionOfInterest;
  /** Optional mirror parameter for omnidirectional (mei) camera models. */
  xi?: number;
};

// capitalization of single-letter matrix names is different between
// ROS 1 and ROS 2. This type represents that ambiguity, before normalizing into
// CameraInfo type
/** IncomingCameraInfo 信息类型 */
export type IncomingCameraInfo = {
  header: Header;
  height: number;
  width: number;
  distortion_model: string;
  D: number[] | undefined;
  K: Matrix3 | [] | undefined;
  R: Matrix3 | [] | undefined;
  P: Matrix3x4 | [] | undefined;
  d: number[] | undefined;
  k: Matrix3 | [] | undefined;
  r: Matrix3 | [] | undefined;
  p: Matrix3x4 | [] | undefined;
  binning_x: number;
  binning_y: number;
  roi: RegionOfInterest;
  /** Optional mirror parameter for omnidirectional (mei) camera models. */
  xi?: number;
};

/** Image 类型 */
export type Image = {
  header: Header;
  height: number;
  width: number;
  encoding: string;
  is_bigendian: boolean;
  step: number;
  data: Int8Array | Uint8Array;
};

/** CompressedImage 类型 */
export type CompressedImage = {
  header: Header;
  format: string;
  data: Uint8Array;
};

/** JointState 状态类型 */
export type JointState = {
  header: Header;
  name: string[];
  position: number[];
  velocity: number[];
  effort: number[];
};

/** TIME_ZERO 组件 */
export const TIME_ZERO = { sec: 0, nsec: 0 };

/** TRANSFORM_STAMPED_DATATYPES 组件 */
export const TRANSFORM_STAMPED_DATATYPES = new Set<string>();
addRosDataType(TRANSFORM_STAMPED_DATATYPES, "geometry_msgs/TransformStamped");

/** TF_DATATYPES 组件 */
export const TF_DATATYPES = new Set<string>();
addRosDataType(TF_DATATYPES, "tf/tfMessage");
addRosDataType(TF_DATATYPES, "tf2_msgs/TFMessage");
// Some custom protobuf schemas use tf_msgs as the package name instead of tf/tf2_msgs
addRosDataType(TF_DATATYPES, "tf_msgs/TFMessage");

/** MARKER_DATATYPES 组件 */
export const MARKER_DATATYPES = new Set<string>();
addRosDataType(MARKER_DATATYPES, "visualization_msgs/Marker");

/** MARKER_ARRAY_DATATYPES 组件 */
export const MARKER_ARRAY_DATATYPES = new Set<string>();
addRosDataType(MARKER_ARRAY_DATATYPES, "visualization_msgs/MarkerArray");
// Support legacy "studio_msgs/MarkerArray" datatype name
addRosDataType(MARKER_ARRAY_DATATYPES, "studio_msgs/MarkerArray");

/** OCCUPANCY_GRID_DATATYPES 组件 */
export const OCCUPANCY_GRID_DATATYPES = new Set<string>();
addRosDataType(OCCUPANCY_GRID_DATATYPES, "nav_msgs/OccupancyGrid");

/** NN_OCC_DATATYPES 组件 */
export const NN_OCC_DATATYPES = new Set<string>();
addRosDataType(NN_OCC_DATATYPES, "perception_nn_msgs/NNOccMsg");

/** POINTCLOUD_DATATYPES 组件 */
export const POINTCLOUD_DATATYPES = new Set<string>();
addRosDataType(POINTCLOUD_DATATYPES, "sensor_msgs/PointCloud2");

/** LASERSCAN_DATATYPES 组件 */
export const LASERSCAN_DATATYPES = new Set<string>();
addRosDataType(LASERSCAN_DATATYPES, "sensor_msgs/LaserScan");

/** VELODYNE_SCAN_DATATYPES 组件 */
export const VELODYNE_SCAN_DATATYPES = new Set<string>();
addRosDataType(VELODYNE_SCAN_DATATYPES, "velodyne_msgs/VelodyneScan");

/** POSE_STAMPED_DATATYPES 组件 */
export const POSE_STAMPED_DATATYPES = new Set<string>();
addRosDataType(POSE_STAMPED_DATATYPES, "geometry_msgs/PoseStamped");

/** POSE_WITH_COVARIANCE_STAMPED_DATATYPES 组件 */
export const POSE_WITH_COVARIANCE_STAMPED_DATATYPES = new Set<string>();
addRosDataType(POSE_WITH_COVARIANCE_STAMPED_DATATYPES, "geometry_msgs/PoseWithCovarianceStamped");

/** POSE_ARRAY_DATATYPES 组件 */
export const POSE_ARRAY_DATATYPES = new Set<string>();
addRosDataType(POSE_ARRAY_DATATYPES, "geometry_msgs/PoseArray");

/** NAV_PATH_DATATYPES 组件 */
export const NAV_PATH_DATATYPES = new Set<string>();
addRosDataType(NAV_PATH_DATATYPES, "nav_msgs/Path");

/** CAMERA_INFO_DATATYPES 组件 */
export const CAMERA_INFO_DATATYPES = new Set<string>();
addRosDataType(CAMERA_INFO_DATATYPES, "sensor_msgs/CameraInfo");

/** IMAGE_DATATYPES 组件 */
export const IMAGE_DATATYPES = new Set<string>();
addRosDataType(IMAGE_DATATYPES, "sensor_msgs/Image");

/** COMPRESSED_IMAGE_DATATYPES 组件 */
export const COMPRESSED_IMAGE_DATATYPES = new Set<string>();
addRosDataType(COMPRESSED_IMAGE_DATATYPES, "sensor_msgs/CompressedImage");

/** POLYGON_STAMPED_DATATYPES 组件 */
export const POLYGON_STAMPED_DATATYPES = new Set<string>();
addRosDataType(POLYGON_STAMPED_DATATYPES, "geometry_msgs/PolygonStamped");

/** JOINTSTATE_DATATYPES 组件 */
export const JOINTSTATE_DATATYPES = new Set<string>();
addRosDataType(JOINTSTATE_DATATYPES, "sensor_msgs/JointState");

/** IMAGE_MARKER_DATATYPES 组件 */
export const IMAGE_MARKER_DATATYPES = new Set<string>();
addRosDataType(IMAGE_MARKER_DATATYPES, "visualization_msgs/ImageMarker");

/** Not real type offered by ROS, but historically Studio has supported it */
export const IMAGE_MARKER_ARRAY_DATATYPES = new Set<string>();
addRosDataType(IMAGE_MARKER_ARRAY_DATATYPES, "visualization_msgs/ImageMarkerArray");

// Expand single ROS1 dataType into variations for ROS2, protobufs, and custom
// protobuf naming conventions (e.g. tf2_msgs/msg/TFMessage → tf2_msgs.msg.TFMessage).
// These are registered as schema name patterns that the 3D renderer subscribes to.
function addRosDataType(output: Set<string>, dataType: string): Set<string> {
  // ROS1 variation: tf2_msgs/TFMessage
  output.add(dataType);

  const parts = dataType.split("/");
  if (parts.length > 1) {
    const base = parts[0];
    const leaf = parts.slice(1).join("/");

    // ROS2 variation: tf2_msgs/msg/TFMessage
    output.add(`${base}/msg/${leaf}`);

    // Protobuf dotted variation (some MCAP writers use . instead of /):
    // tf2_msgs.msg.TFMessage
    output.add(`${base}.msg.${leaf}`);
  }

  // Legacy protobuf variation: ros.tf2_msgs.TFMessage
  output.add("ros." + dataType.split("/").join("."));

  return output;
}
