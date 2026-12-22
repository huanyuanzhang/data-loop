// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件通过测试用例锁定 MeiCameraModel 相关行为，防止后续重构引入回归。

import { CameraInfo, Vector3 } from "@lichtblick/suite";

import { MeiCameraModel } from "./MeiCameraModel";
import { PinholeCameraModel } from "./PinholeCameraModel";

const D4 = [0.1, -0.02, 0.001, 0.0005]; // [k1, k2, p1, p2]

const baseInfo = (customProps: Partial<CameraInfo> = {}): CameraInfo => {
  return {
    D: D4,
    P: [600, 0, 320, 0, 0, 600, 240, 0, 0, 0, 1, 0],
    K: [600, 0, 320, 0, 600, 240, 0, 0, 1],
    R: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    binning_x: 0,
    binning_y: 0,
    distortion_model: "mei",
    height: 480,
    width: 640,
    roi: { x_offset: 0, y_offset: 0, height: 480, width: 640, do_rectify: false },
    ...customProps,
  } as CameraInfo;
};

const outVec3 = (): Vector3 => ({ x: 0, y: 0, z: 0 });

describe("MeiCameraModel", () => {
  it("builds successfully with xi present", () => {
    const model = new MeiCameraModel(baseInfo({ xi: 1.2077200412750244 }));
    expect(model.xi).toBeCloseTo(1.2077200412750244, 9);
    expect(model.fx).toBe(600);
  });

  it("builds successfully when xi is missing (degenerate)", () => {
    const model = new MeiCameraModel(baseInfo({}));
    expect(model.xi).toBe(0);
  });

  it("throws when D has a length other than 0 or 4", () => {
    expect(() => new MeiCameraModel(baseInfo({ D: [1, 2, 3] }))).toThrow(
      "mei model expects D.length=4 (got 3)",
    );
  });

  it("throws when distortion_model is not mei", () => {
    expect(() => new MeiCameraModel(baseInfo({ distortion_model: "equidistant" }))).toThrow(
      'Unrecognized distortion_model "equidistant"',
    );
  });

  it("degenerates to pinhole behavior when xi is 0 or missing", () => {
    const mei = new MeiCameraModel(baseInfo({ xi: 0 }));
    const pinhole = new PinholeCameraModel({
      ...baseInfo({ xi: 0 }),
      distortion_model: "plumb_bob",
    });
    for (const pixel of [
      { x: 0, y: 0 },
      { x: 320, y: 240 },
      { x: 100, y: 400 },
    ]) {
      const a = mei.projectPixelTo3dRay(outVec3(), pixel);
      const b = pinhole.projectPixelTo3dRay(outVec3(), pixel);
      expect(Math.abs(a.x - b.x)).toBeLessThan(1e-9);
      expect(Math.abs(a.y - b.y)).toBeLessThan(1e-9);
      expect(Math.abs(a.z - b.z)).toBeLessThan(1e-9);
    }
  });

  it("projects the optical center to the (0,0,1) ray for xi > 0", () => {
    const model = new MeiCameraModel(baseInfo({ xi: 1.2 }));
    const ray = model.projectPixelTo3dRay(outVec3(), { x: 320, y: 240 });
    expect(ray.x).toBeCloseTo(0, 9);
    expect(ray.y).toBeCloseTo(0, 9);
    expect(ray.z).toBeCloseTo(1, 9);
  });

  it("returns unit-length rays and z=1 plane points for xi > 0", () => {
    const model = new MeiCameraModel(baseInfo({ xi: 1.2 }));
    for (const pixel of [
      { x: 0, y: 0 },
      { x: 640, y: 480 },
      { x: 50, y: 350 },
    ]) {
      const ray = model.projectPixelTo3dRay(outVec3(), pixel);
      const len = Math.hypot(ray.x, ray.y, ray.z);
      expect(len).toBeCloseTo(1, 9);
      const plane = model.projectPixelTo3dPlane(outVec3(), pixel);
      expect(plane.z).toBe(1);
      expect(Number.isFinite(plane.x)).toBe(true);
      expect(Number.isFinite(plane.y)).toBe(true);
    }
  });

  it("keeps rays pointing in the correct direction for the wide omni FOV", () => {
    const model = new MeiCameraModel(
      baseInfo({ xi: 1.2, P: [300, 0, 320, 0, 0, 300, 240, 0, 0, 0, 1, 0] }),
    );
    // Left-of-center pixel: ray points left, and (xi>0 mirror) the angle grows
    // faster than a pinhole, so z shrinks toward/behind the image plane.
    const ray = model.projectPixelTo3dRay(outVec3(), { x: 30, y: 240 });
    expect(ray.x).toBeLessThan(0);
    expect(Math.abs(ray.z)).toBeLessThan(1);
    const rayCenter = model.projectPixelTo3dRay(outVec3(), { x: 320, y: 240 });
    expect(rayCenter.x).toBeCloseTo(0, 9);
    expect(rayCenter.y).toBeCloseTo(0, 9);
    expect(rayCenter.z).toBeCloseTo(1, 9);
    expect(rayCenter.z).toBeGreaterThan(Math.abs(ray.z));
  });
});