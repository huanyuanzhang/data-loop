// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// Mei omni-directional camera model (central catadioptric / unified sphere model).
//
// The normalized image point (u, v) is related to the 3D ray direction by the
// unified model with mirror parameter xi:
//   d = (u * z, v * z, z - xi)
//   z = (xi + sqrt(1 + (1 - xi^2) * (u^2 + v^2))) / (u^2 + v^2 + 1)
//
// Distortion coefficients D = [k1, k2, p1, p2] applied in plumb-bob form before
// the omni projection. When xi is missing or zero the model degenerates to a
// regular pinhole (plumb_bob) camera.
//
// Intrinsics are read from the projection matrix P (same convention as
// PinholeCameraModel: fx=P[0], fy=P[5], cx=P[2], cy=P[6]).

import { CameraInfo, ICameraModel } from "@lichtblick/suite";

import { PinholeCameraModel } from "./PinholeCameraModel";

type Vector2 = { x: number; y: number };

type Vector3 = { x: number; y: number; z: number };

type Matrix3 = [number, number, number, number, number, number, number, number, number];

// prettier-ignore
type Matrix3x4 = [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
];

const EPSILON = 1e-9;

export class MeiCameraModel implements ICameraModel {
  public D: Readonly<[number, number, number, number]>;
  public K: Readonly<Matrix3>;
  public P: Readonly<Matrix3x4>;
  public R: Readonly<Matrix3>;
  public readonly width: number;
  public readonly height: number;
  /** Mirror parameter xi. Zero (or missing) degrades the model to `plumb_bob`. */
  public xi: number;

  public fx: number;
  public fy: number;
  public cx: number;
  public cy: number;

  /** Used when xi is zero/missing: mei degenerates to a pinhole projection. */
  #pinhole: PinholeCameraModel;

  public constructor(info: CameraInfo) {
    const { distortion_model: model, D, K, P, R, width, height, xi } = info;
    const fx = P[0];
    const fy = P[5];

    this.fx = fx ?? 0;
    this.fy = fy ?? 0;
    this.cx = P[2] ?? 0;
    this.cy = P[6] ?? 0;

    if (width <= 0 || height <= 0) {
      throw new Error(`Invalid image size ${width}x${height}`);
    }
    if (model !== "mei") {
      throw new Error(`Unrecognized distortion_model "${model}"`);
    }
    if (D.length !== 0 && D.length !== 4) {
      throw new Error(`mei model expects D.length=4 (got ${D.length})`);
    }
    if (K.length !== 0 && K.length !== 9) {
      throw new Error(`K.length=${K.length}, expected 9`);
    }
    if (P.length !== 12) {
      throw new Error(`P.length=${P.length}, expected 12`);
    }
    if (R.length !== 0 && R.length !== 9) {
      throw new Error(`R.length=${R.length}, expected 9`);
    }
    if (fx === 0 || fy === 0) {
      throw new Error(`Invalid focal length (fx=${fx}, fy=${fy})`);
    }

    const d4: [number, number, number, number] = [
      D[0] ?? 0,
      D[1] ?? 0,
      D[2] ?? 0,
      D[3] ?? 0,
    ];
    if (!(d4.every((v) => Number.isFinite(v)))) {
      throw new Error("Invalid distortion coefficients (expected finite numbers)");
    }
    this.D = d4;
    this.K = K.length === 9 ? (K as Matrix3) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
    this.P = P as Matrix3x4;
    this.R = R.length === 9 ? (R as Matrix3) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
    this.width = width;
    this.height = height;
    this.xi = xi ?? 0;

    // Degenerate path: reuse the pinhole implementation with D interpreted as
    // plumb_bob [k1, k2, p1, p2] (PinholeCameraModel pads D to 8 coefficients).
    this.#pinhole = new PinholeCameraModel({
      ...info,
      distortion_model: "plumb_bob",
      D: d4,
    });
  }

  /** Undo plumb-bob distortion (k1, k2, p1, p2) via fixed-point iteration. */
  private undistortPlumbBob(x: number, y: number): { x: number; y: number } {
    const [k1, k2, p1, p2] = this.D;
    const x0 = x;
    const y0 = y;
    const count = k1 !== 0 || k2 !== 0 || p1 !== 0 || p2 !== 0 ? 5 : 1;
    for (let i = 0; i < count; i++) {
      const xx = x * x;
      const yy = y * y;
      const xy = x * y;
      const r2 = xx + yy;
      const r4 = r2 * r2;
      const cdist = 1 + k1 * r2 + k2 * r4;
      const deltaX = 2 * p1 * xy + p2 * (r2 + 2 * xx);
      const deltaY = p1 * (r2 + 2 * yy) + 2 * p2 * xy;
      x = (x0 - deltaX) / cdist;
      y = (y0 - deltaY) / cdist;
    }
    return { x, y };
  }

  /** Normalized (undistorted) image point -> 3D ray direction (unit vector). */
  public projectPixelTo3dRay(out: Vector3, pixel: Readonly<Vector2>): Vector3 {
    const { fx, fy, cx, cy } = this;
    const xD = (pixel.x - cx) / fx;
    const yD = (pixel.y - cy) / fy;

    if (this.xi === 0) {
      // Degenerate: pinhole projection.
      this.#pinhole.projectPixelTo3dRay(out, pixel);
      return out;
    }

    const undist = this.undistortPlumbBob(xD, yD);
    const u = undist.x;
    const v = undist.y;
    const r2 = u * u + v * v;
    const xi = this.xi;
    const z = (xi + Math.sqrt(Math.max(0, 1 + (1 - xi * xi) * r2))) / (r2 + 1);

    let x = u * z;
    let y = v * z;
    let dirZ = z - xi;
    const invNorm = 1.0 / Math.hypot(x, y, dirZ);
    x *= invNorm;
    y *= invNorm;
    dirZ *= invNorm;
    out.x = x;
    out.y = y;
    out.z = dirZ;
    return out;
  }

  public projectPixelTo3dPlane(out: Vector3, pixel: Readonly<Vector2>): Vector3 {
    if (this.xi === 0) {
      this.#pinhole.projectPixelTo3dPlane(out, pixel);
      return out;
    }

    // Compute ray direction then map back onto the z=1 plane (same output
    // convention as PinholeCameraModel). Rays beyond ~90 degrees are clamped
    // onto the ~89° cone boundary so the image mesh stays bounded, continuous
    // and non-flipping.
    this.projectPixelTo3dRay(out, pixel);
    const MAX_THETA = (89 * Math.PI) / 180;
    const dirZ = Math.min(1, Math.max(-1, out.z));
    const theta = Math.acos(dirZ);
    if (theta <= MAX_THETA && out.z > EPSILON) {
      out.x /= out.z;
      out.y /= out.z;
    } else {
      const r = Math.hypot(out.x, out.y);
      const rPlane = Math.tan(MAX_THETA);
      const scale = r > EPSILON ? rPlane / r : 0;
      out.x *= scale;
      out.y *= scale;
    }
    out.z = 1.0;
    return out;
  }
}