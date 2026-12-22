// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { vec3, quat, mat4, ReadonlyMat4 } from "gl-matrix";

/** Point 类型 */
export type Point = {
  x: number;
  y: number;
  z: number;
};

/** Orientation 类型 */
export type Orientation = {
  x: number;
  y: number;
  z: number;
  w: number;
};

/** Pose 类型 */
export type Pose = {
  position: Point;
  orientation: Orientation;
};

/** make Pose */
export function makePose(): Pose {
  return { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } };
}

/** xyzrpy To Pose */
export function xyzrpyToPose(xyz: vec3, rpy: vec3): Pose {
  const o = quat.fromEuler([0, 0, 0, 1], rpy[0], rpy[1], rpy[2]);
  return {
    position: { x: xyz[0], y: xyz[1], z: xyz[2] },
    orientation: { x: o[0], y: o[1], z: o[2], w: o[3] },
  };
}

// Helper functions for constructing geometry primitives that can be used with
// gl-matrix. These methods are preferred over gl-matrix equivalents since
// they produce number[] arrays 而不是Float32Array, which have less
// precision and are slower (float32 requires upcasting/downcasting to do math
// in JavaScript).

/** vec3 Identity */
export function vec3Identity(): vec3 {
  return [0, 0, 0];
}

/** vec3 From 值 */
export function vec3FromValues(x: number, y: number, z: number): vec3 {
  return [x, y, z];
}

/** vec3 Clone */
export function vec3Clone(a: vec3): vec3 {
  return [a[0], a[1], a[2]];
}

/** quat Identity */
export function quatIdentity(): quat {
  return [0, 0, 0, 1];
}

/** quat From 值 */
export function quatFromValues(x: number, y: number, z: number, w: number): quat {
  return [x, y, z, w];
}

/** quat Clone */
export function quatClone(q: quat): quat {
  return [q[0], q[1], q[2], q[3]];
}

/** mat4 Identity */
export function mat4Identity(): mat4 {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

/** mat4 From 值 */
export function mat4FromValues(
  m00: number,
  m01: number,
  m02: number,
  m03: number,
  m10: number,
  m11: number,
  m12: number,
  m13: number,
  m20: number,
  m21: number,
  m22: number,
  m23: number,
  m30: number,
  m31: number,
  m32: number,
  m33: number,
): mat4 {
  return [m00, m01, m02, m03, m10, m11, m12, m13, m20, m21, m22, m23, m30, m31, m32, m33];
}

/** mat4 Clone */
export function mat4Clone(m: mat4): mat4 {
  return [
    m[0],
    m[1],
    m[2],
    m[3],
    m[4],
    m[5],
    m[6],
    m[7],
    m[8],
    m[9],
    m[10],
    m[11],
    m[12],
    m[13],
    m[14],
    m[15],
  ];
}

/**
 * 测试 if two numbers are approximately equal.
 */
export function approxEq(v1: number, v2: number, epsilon = 0.00001): boolean {
  return Math.abs(v1 - v2) <= epsilon;
}

/**
 * 测试 if two quaternions are approximately equal.
 */
export function quatAproxEq(q1: Orientation, q2: Orientation): boolean {
  return (
    approxEq(q1.x, q2.x) && approxEq(q1.y, q2.y) && approxEq(q1.z, q2.z) && approxEq(q1.w, q2.w)
  );
}

/**
 * 测试 if two poses are approximately equal.
 */
export function poseApproxEq(p1: Pose, p2: Pose): boolean {
  return (
    approxEq(p1.position.x, p2.position.x) &&
    approxEq(p1.position.y, p2.position.y) &&
    approxEq(p1.position.z, p2.position.z) &&
    quatAproxEq(p1.orientation, p2.orientation)
  );
}

/**
 * 返回quaternion representing rotational 组件 of a
 * transformation matrix. matrix must not have any scaling applied to it.
 * @param out Quaternion to receive rotation 组件
 * @param mat Matrix to be decomposed (input)
 * @param scaling Scaling of matrix (input)
 * @return out
 */
export function getRotationNoScaling(out: quat, mat: ReadonlyMat4): quat {
  const m11 = mat[0];
  const m12 = mat[1];
  const m13 = mat[2];
  const m21 = mat[4];
  const m22 = mat[5];
  const m23 = mat[6];
  const m31 = mat[8];
  const m32 = mat[9];
  const m33 = mat[10];
  const trace = m11 + m22 + m33;
  let S = 0;
  if (trace > 0) {
    S = Math.sqrt(trace + 1.0) * 2;
    out[3] = 0.25 * S;
    out[0] = (m23 - m32) / S;
    out[1] = (m31 - m13) / S;
    out[2] = (m12 - m21) / S;
  } else if (m11 > m22 && m11 > m33) {
    S = Math.sqrt(1.0 + m11 - m22 - m33) * 2;
    out[3] = (m23 - m32) / S;
    out[0] = 0.25 * S;
    out[1] = (m12 + m21) / S;
    out[2] = (m31 + m13) / S;
  } else if (m22 > m33) {
    S = Math.sqrt(1.0 + m22 - m11 - m33) * 2;
    out[3] = (m31 - m13) / S;
    out[0] = (m12 + m21) / S;
    out[1] = 0.25 * S;
    out[2] = (m23 + m32) / S;
  } else {
    S = Math.sqrt(1.0 + m33 - m11 - m22) * 2;
    out[3] = (m12 - m21) / S;
    out[0] = (m31 + m13) / S;
    out[1] = (m23 + m32) / S;
    out[2] = 0.25 * S;
  }
  return out;
}
