// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// Kannala-Brandt equidistant fisheye camera model (OpenCV `fisheye` / ROS `equidistant`).
//
// Distortion coefficients D = [k1, k2, k3, k4] with model
//   theta_d = theta * (1 + k1*theta^2 + k2*theta^4 + k3*theta^6 + k4*theta^8)
// where theta is the angle between the incoming ray and the optical axis.
//
// Intrinsics are read from the projection matrix P (same convention as
// PinholeCameraModel: fx=P[0], fy=P[5], cx=P[2], cy=P[6]).

import { CameraInfo, ICameraModel } from "@lichtblick/suite";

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

export class EquidistantCameraModel implements ICameraModel {
  public D: Readonly<[number, number, number, number]>;
  public K: Readonly<Matrix3>;
  public P: Readonly<Matrix3x4>;
  public R: Readonly<Matrix3>;
  public readonly width: number;
  public readonly height: number;

  public fx: number;
  public fy: number;
  public cx: number;
  public cy: number;

  public constructor(info: CameraInfo) {
    const { distortion_model: model, D, K, P, R, width, height } = info;
    const fx = P[0];
    const fy = P[5];

    this.fx = fx ?? 0;
    this.fy = fy ?? 0;
    this.cx = P[2] ?? 0;
    this.cy = P[6] ?? 0;

    if (width <= 0 || height <= 0) {
      throw new Error(`Invalid image size ${width}x${height}`);
    }
    if (model !== "equidistant") {
      throw new Error(`Unrecognized distortion_model "${model}"`);
    }
    if (D.length !== 0 && D.length !== 4) {
      throw new Error(`equidistant model expects D.length=4 (got ${D.length})`);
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
  }

  /** Solve theta for theta_d = theta (1 + k1 t^2 + k2 t^4 + k3 t^6 + k4 t^8) via Newton iteration. */
  private solveTheta(thetaD: number): number | undefined {
    const [k1, k2, k3, k4] = this.D;
    if (thetaD <= EPSILON) {
      return 0;
    }
    // Initial guess: theta = theta_d (valid when distortion is mild).
    let theta = thetaD;
    for (let i = 0; i < 30; i++) {
      const t2 = theta * theta;
      const t4 = t2 * t2;
      const t6 = t4 * t2;
      const t8 = t4 * t4;
      const f = theta * (1 + k1 * t2 + k2 * t4 + k3 * t6 + k4 * t8) - thetaD;
      const df = 1 + 3 * k1 * t2 + 5 * k2 * t4 + 7 * k3 * t6 + 9 * k4 * t8;
      if (df === 0) {
        break;
      }
      const next = theta - f / df;
      if (!Number.isFinite(next) || next < 0) {
        break;
      }
      if (Math.abs(next - theta) < 1e-10 * Math.max(1, theta)) {
        theta = next;
        break;
      }
      theta = next;
    }
    // The distortion polynomial only covers a limited FOV; pixels beyond the
    // supported angle cannot be undistorted and are treated as out-of-frame.
    const g =
      theta * (1 + k1 * theta * theta + k2 * theta ** 4 + k3 * theta ** 6 + k4 * theta ** 8);
    return Math.abs(g - thetaD) < Math.max(1e-6, 1e-3 * thetaD) ? theta : undefined;
  }

  /**
   * Undo distortion for a normalized distorted point, returning the unit ray
   * direction in spherical form (x, y, z). Using the spherical direction (rather
   * than a z=1 plane point) keeps the sign correct beyond 90 degrees.
   */
  private rayFromDistorted(xD: number, yD: number): { x: number; y: number; z: number } {
    const rD = Math.hypot(xD, yD);
    if (rD <= EPSILON) {
      return { x: 0, y: 0, z: 1 };
    }
    const cosPhi = xD / rD;
    const sinPhi = yD / rD;
    // In the equidistant model the distorted radial distance equals theta_d
    // (|x_d| = theta_d for unit focal length).
    const thetaD = rD;
    const theta = this.solveTheta(thetaD);
    // When the pixel is beyond the model's supported FOV (no theta solves the
    // distortion polynomial), fall back to theta_d so the direction stays
    // continuous and non-flipped near the image boundary.
    const effTheta = theta ?? thetaD;
    return {
      x: Math.sin(effTheta) * cosPhi,
      y: Math.sin(effTheta) * sinPhi,
      z: Math.cos(effTheta),
    };
  }

  /** Apply distortion (used by tests for round-trip validation). */
  public distortRay(out: Vector2, x: number, y: number): Vector2 {
    const [k1, k2, k3, k4] = this.D;
    const r = Math.hypot(x, y);
    if (r <= EPSILON) {
      out.x = 0;
      out.y = 0;
      return out;
    }
    const theta = Math.atan(r);
    const t2 = theta * theta;
    const t4 = t2 * t2;
    const t6 = t4 * t2;
    const t8 = t4 * t4;
    const thetaD = theta * (1 + k1 * t2 + k2 * t4 + k3 * t6 + k4 * t8);
    const scale = thetaD / r;
    out.x = x * scale;
    out.y = y * scale;
    return out;
  }

  public projectPixelTo3dPlane(out: Vector3, pixel: Readonly<Vector2>): Vector3 {
    const { fx, fy, cx, cy } = this;
    const dir = this.rayFromDistorted((pixel.x - cx) / fx, (pixel.y - cy) / fy);
    // Perspective (z=1) plane point for the in-FOV region. Pixels beyond the
    // perspective limit are clamped onto the ~89° cone boundary so the image
    // mesh stays bounded, continuous and non-flipping (a "rectified" look).
    const MAX_THETA = (89 * Math.PI) / 180;
    const dirZ = Math.min(1, Math.max(-1, dir.z));
    const theta = Math.acos(dirZ);
    if (theta <= MAX_THETA && dir.z > EPSILON) {
      out.x = dir.x / dir.z;
      out.y = dir.y / dir.z;
    } else {
      const r = Math.hypot(dir.x, dir.y);
      const rPlane = Math.tan(MAX_THETA);
      const scale = r > EPSILON ? rPlane / r : 0;
      out.x = dir.x * scale;
      out.y = dir.y * scale;
    }
    out.z = 1.0;
    return out;
  }

  public projectPixelTo3dRay(out: Vector3, pixel: Readonly<Vector2>): Vector3 {
    const { fx, fy, cx, cy } = this;
    const dir = this.rayFromDistorted((pixel.x - cx) / fx, (pixel.y - cy) / fy);
    const invNorm = 1.0 / Math.hypot(dir.x, dir.y, dir.z);
    out.x = dir.x * invNorm;
    out.y = dir.y * invNorm;
    out.z = dir.z * invNorm;
    return out;
  }
}