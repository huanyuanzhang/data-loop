// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { FrameTransform, FrameTransforms, NumericType } from "@foxglove/schemas";

import type { Time } from "@lichtblick/rostime";

import type { PartialMessage } from "./SceneExtension";
import {
  ColorRGBA,
  Header,
  Matrix6,
  PointFieldType,
  Quaternion,
  TFMessage,
  Transform,
  TransformStamped,
  Vector3,
} from "./ros";
import type { Pose } from "./transforms";

// Legacy foxglove.Transform type -- see https://github.com/foxglove/schemas/pull/46
type LegacyTransform = {
  timestamp: Time;
  translation: Vector3;
  rotation: Quaternion;
};
// Legacy foxglove.FrameTransform type -- see https://github.com/foxglove/schemas/pull/46
/** LegacyFrameTransform 类型 */
export type LegacyFrameTransform = {
  timestamp: Time;
  parent_frame_id: string;
  child_frame_id: string;
  transform: LegacyTransform;
};

/** 规范化Time */
export function normalizeTime(time: Partial<Time> | undefined): Time {
  if (!time) {
    return { sec: 0, nsec: 0 };
  }
  // ROS2 builtin_interfaces/Time uses `nanosec`; accept it so raw bridge
  // messages do not silently lose sub-second precision.
  const nsec = time.nsec ?? (time as { nanosec?: number }).nanosec ?? 0;
  return { sec: time.sec ?? 0, nsec };
}

/** 规范化Byte Array */
export function normalizeByteArray(byteArray: unknown): Uint8Array {
  if (byteArray == undefined) {
    return new Uint8Array(0);
  } else if (byteArray instanceof Uint8Array) {
    return byteArray;
  } else if (Array.isArray(byteArray) || byteArray instanceof ArrayBuffer) {
    return new Uint8Array(byteArray);
  } else {
    return new Uint8Array(0);
  }
}

/** 规范化Int8 Array */
export function normalizeInt8Array(int8Array: unknown): Int8Array {
  if (int8Array == undefined) {
    return new Int8Array(0);
  } else if (int8Array instanceof Int8Array) {
    return int8Array;
  } else if (Array.isArray(int8Array) || int8Array instanceof ArrayBuffer) {
    return new Int8Array(int8Array);
  } else {
    return new Int8Array(0);
  }
}

/** 规范化Float32 Array */
export function normalizeFloat32Array(array: unknown): Float32Array {
  if (array == undefined) {
    return new Float32Array(0);
  } else if (array instanceof Float32Array) {
    return array;
  } else if (
    Array.isArray(array) ||
    array instanceof ArrayBuffer ||
    array instanceof Float64Array
  ) {
    return new Float32Array(array);
  } else {
    return new Float32Array(0);
  }
}

/** 规范化Vector3 */
export function normalizeVector3(vector: Partial<Vector3> | undefined): Vector3 {
  if (!vector) {
    return { x: 0, y: 0, z: 0 };
  }
  return { x: vector.x ?? 0, y: vector.y ?? 0, z: vector.z ?? 0 };
}

/** 规范化Vector3s */
export function normalizeVector3s(
  vectors: (Partial<Vector3> | undefined)[] | undefined,
): Vector3[] {
  if (!vectors) {
    return [];
  }
  return vectors.map(normalizeVector3);
}

/** 规范化Matrix6 */
export function normalizeMatrix6(mat: number[] | undefined): Matrix6 {
  if (mat?.length !== 36 || typeof mat[0] !== "number") {
    // prettier-ignore
    return [
      1, 0, 0, 0, 0, 0,
      0, 1, 0, 0, 0, 0,
      0, 0, 1, 0, 0, 0,
      0, 0, 0, 1, 0, 0,
      0, 0, 0, 0, 1, 0,
      0, 0, 0, 0, 0, 1
    ];
  }
  return mat as Matrix6;
}

// ts-unused-exports:disable-next-line
/** 规范化Quaternion */
export function normalizeQuaternion(quat: Partial<Quaternion> | undefined): Quaternion {
  if (!quat) {
    return { x: 0, y: 0, z: 0, w: 1 };
  }
  return { x: quat.x ?? 0, y: quat.y ?? 0, z: quat.z ?? 0, w: quat.w ?? 0 };
}

/** 规范化Color R G B A */
export function normalizeColorRGBA(color: Partial<ColorRGBA> | undefined): ColorRGBA {
  if (!color) {
    return { r: 0, g: 0, b: 0, a: 1 };
  }
  // alpha defaults to 1 if unspecified
  return { r: color.r ?? 0, g: color.g ?? 0, b: color.b ?? 0, a: color.a ?? 1 };
}

/** 规范化Color R G B As */
export function normalizeColorRGBAs(
  colors: (Partial<ColorRGBA> | undefined)[] | undefined,
): ColorRGBA[] {
  if (!colors) {
    return [];
  }
  return colors.map(normalizeColorRGBA);
}

/** 规范化Pose */
export function normalizePose(pose: PartialMessage<Pose> | undefined): Pose {
  return {
    position: normalizeVector3(pose?.position),
    orientation: normalizeQuaternion(pose?.orientation),
  };
}

/** 规范化Header */
export function normalizeHeader(header: PartialMessage<Header> | undefined): Header {
  return {
    frame_id: header?.frame_id ?? "",
    stamp: normalizeTime(header?.stamp),
    seq: header?.seq,
  };
}

// ts-unused-exports:disable-next-line
/** 规范化Transform */
export function normalizeTransform(transform: PartialMessage<Transform> | undefined): Transform {
  return {
    translation: normalizeVector3(transform?.translation),
    rotation: normalizeQuaternion(transform?.rotation),
  };
}

/** 规范化Transform Stamped */
export function normalizeTransformStamped(
  transform: PartialMessage<TransformStamped> | undefined,
): TransformStamped {
  return {
    header: normalizeHeader(transform?.header),
    child_frame_id: transform?.child_frame_id ?? "",
    transform: normalizeTransform(transform?.transform),
  };
}

/** 规范化T F Message */
export function normalizeTFMessage(tfMessage: PartialMessage<TFMessage> | undefined): TFMessage {
  return {
    transforms: (tfMessage?.transforms ?? []).map(normalizeTransformStamped),
  };
}

/** 规范化Frame Transform */
export function normalizeFrameTransform(
  frameTransform:
    | (PartialMessage<FrameTransform> & PartialMessage<LegacyFrameTransform>)
    | undefined,
): FrameTransform {
  return {
    timestamp: normalizeTime(frameTransform?.timestamp),
    parent_frame_id: frameTransform?.parent_frame_id ?? "",
    child_frame_id: frameTransform?.child_frame_id ?? "",
    translation: normalizeVector3(
      frameTransform?.translation ?? frameTransform?.transform?.translation,
    ),
    rotation: normalizeQuaternion(frameTransform?.rotation ?? frameTransform?.transform?.rotation),
  };
}

/** 规范化Frame Transforms */
export function normalizeFrameTransforms(
  frameTransforms: PartialMessage<FrameTransforms> | undefined,
): FrameTransforms {
  return {
    transforms: (frameTransforms?.transforms ?? []).map(normalizeFrameTransform),
  };
}

/** numeric 类型 To Point Field 类型 */
export function numericTypeToPointFieldType(type: NumericType): PointFieldType {
  switch (type) {
    case NumericType.UINT8:
      return PointFieldType.UINT8;
    case NumericType.INT8:
      return PointFieldType.INT8;
    case NumericType.UINT16:
      return PointFieldType.UINT16;
    case NumericType.INT16:
      return PointFieldType.INT16;
    case NumericType.UINT32:
      return PointFieldType.UINT32;
    case NumericType.INT32:
      return PointFieldType.INT32;
    case NumericType.FLOAT32:
      return PointFieldType.FLOAT32;
    case NumericType.FLOAT64:
      return PointFieldType.FLOAT64;
    default:
      return PointFieldType.UNKNOWN;
  }
}
