// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件通过测试用例锁定 EquidistantCameraModel 相关行为，防止后续重构引入回归。

import { CameraInfo, Vector2, Vector3 } from "@lichtblick/suite";

import { EquidistantCameraModel } from "./EquidistantCameraModel";

const baseInfo = (customProps: Partial<CameraInfo> = {}): CameraInfo => {
  return {
    D: [0.1, -0.02, 0.001, 0.0],
    P: [600, 0, 320, 0, 0, 600, 240, 0, 0, 0, 1, 0],
    K: [600, 0, 320, 0, 600, 240, 0, 0, 1],
    R: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    binning_x: 0,
    binning_y: 0,
    distortion_model: "equidistant",
    height: 480,
    width: 640,
    roi: { x_offset: 0, y_offset: 0, height: 480, width: 640, do_rectify: false },
    ...customProps,
  } as CameraInfo;
};

const outVec2 = (): Vector2 => ({ x: 0, y: 0 });
const outVec3 = (): Vector3 => ({ x: 0, y: 0, z: 0 });

describe("EquidistantCameraModel", () => {
  it("builds successfully with a valid CameraInfo", () => {
    const model = new EquidistantCameraModel(baseInfo());
    expect(model.fx).toBe(600);
    expect(model.fy).toBe(600);
    expect(model.cx).toBe(320);
    expect(model.cy).toBe(240);
    expect(model.width).toBe(640);
    expect(model.height).toBe(480);
  });

  it("builds successfully when D is empty (no distortion)", () => {
    expect(() => new EquidistantCameraModel(baseInfo({ D: [] }))).not.toThrow();
  });

  it("throws when D has a length other than 0 or 4", () => {
    expect(() => new EquidistantCameraModel(baseInfo({ D: [1, 2, 3] }))).toThrow(
      "equidistant model expects D.length=4 (got 3)",
    );
    expect(() => new EquidistantCameraModel(baseInfo({ D: [1, 2, 3, 4, 5] }))).toThrow(
      "equidistant model expects D.length=4 (got 5)",
    );
  });

  it("throws when distortion_model is not equidistant", () => {
    expect(() => new EquidistantCameraModel(baseInfo({ distortion_model: "plumb_bob" }))).toThrow(
      'Unrecognized distortion_model "plumb_bob"',
    );
  });

  it("projects the optical center to the (0,0,1) ray", () => {
    const model = new EquidistantCameraModel(baseInfo());
    const ray = model.projectPixelTo3dRay(outVec3(), { x: 320, y: 240 });
    expect(ray.x).toBeCloseTo(0, 9);
    expect(ray.y).toBeCloseTo(0, 9);
    expect(ray.z).toBeCloseTo(1, 9);
  });

  it("supports wide-FOV rays beyond the pinhole frustum", () => {
    // Wide image (1280px) so an 80-degree ray distorted by a monotonic fisheye
    // polynomial lands inside the frame; the recovered ray must keep ~80deg.
    const model = new EquidistantCameraModel(
      baseInfo({
        D: [-0.3, 0.05, 0, 0],
        P: [600, 0, 640, 0, 0, 600, 480, 0, 0, 0, 1, 0],
        K: [600, 0, 640, 0, 600, 480, 0, 0, 1],
        width: 1280,
        height: 960,
      }),
    );
    const theta = (80 * Math.PI) / 180;
    const xNorm = Math.tan(theta); // undistorted normalized coordinate
    // Distorted normalized coordinate
    const distorted = model.distortRay(outVec2(), xNorm, 0);
    // It must land within the image
    const u = distorted.x * model.fx + model.cx;
    expect(u).toBeGreaterThan(0);
    expect(u).toBeLessThan(1280);
    // Round-trip: the ray recovered from the pixel keeps the wide angle
    const ray = model.projectPixelTo3dRay(outVec3(), { x: u, y: 480 });
    const angleFromAxis = Math.atan2(Math.hypot(ray.x, ray.y), Math.abs(ray.z));
    expect(angleFromAxis).toBeCloseTo(theta, 4);
  });

  it("round-trips distorted -> undistorted normalized coordinates", () => {
    const model = new EquidistantCameraModel(baseInfo());
    const samples = [
      { x: 0.1, y: 0.05 },
      { x: -0.3, y: 0.2 },
      { x: 0.6, y: -0.4 },
    ];
    for (const s of samples) {
      const d = model.distortRay(outVec2(), s.x, s.y);
      const plane = model.projectPixelTo3dPlane(outVec3(), {
        x: d.x * model.fx + model.cx,
        y: d.y * model.fy + model.cy,
      });
      expect(Math.abs(plane.x - s.x)).toBeLessThan(1e-6);
      expect(Math.abs(plane.y - s.y)).toBeLessThan(1e-6);
      expect(plane.z).toBeCloseTo(1, 9);
    }
  });

  it("returns unit-length rays", () => {
    const model = new EquidistantCameraModel(baseInfo());
    for (const pixel of [
      { x: 0, y: 0 },
      { x: 640, y: 480 },
      { x: 100, y: 400 },
    ]) {
      const ray = model.projectPixelTo3dRay(outVec3(), pixel);
      const len = Math.hypot(ray.x, ray.y, ray.z);
      expect(len).toBeCloseTo(1, 9);
    }
  });
});