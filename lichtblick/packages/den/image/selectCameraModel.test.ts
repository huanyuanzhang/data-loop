// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件通过测试用例锁定 selectCameraModel.test 相关行为，防止后续重构引入回归。

import { CameraInfo, ICameraModel, Vector3 } from "@lichtblick/suite";

import { EquidistantCameraModel } from "./EquidistantCameraModel";
import { MeiCameraModel } from "./MeiCameraModel";
import { PinholeCameraModel } from "./PinholeCameraModel";
import { selectCameraModel } from "./selectCameraModel";

class MockCameraModel implements ICameraModel {
  public cx = 0;
  public cy = 0;
  public fx = 0;
  public fy = 0;
  public height = 10;
  public width = 10;
  public projectPixelTo3dPlane(): Vector3 {
    return {} as Vector3;
  }
  public projectPixelTo3dRay(): Vector3 {
    return {} as Vector3;
  }
}

describe("selectCameraModel", () => {
  const createCameraInfo = (customProps: Partial<CameraInfo> = {}): CameraInfo => {
    return {
      D: new Array(12).fill(0),
      P: new Array(12).fill(1),
      K: new Array(9).fill(0),
      R: new Array(9).fill(0),
      binning_x: 0,
      binning_y: 0,
      distortion_model: "",
      height: 10,
      width: 10,
      roi: {
        do_rectify: false,
        height: 10,
        width: 10,
        x_offset: 0,
        y_offset: 0,
      },
      ...customProps,
    } as CameraInfo;
  };

  it("should return the specific camera model when available", () => {
    const mockCameraModelName = "mock_model";

    const mockCameraInfo = createCameraInfo({ distortion_model: mockCameraModelName });

    const mockCameraModels = new Map([
      [mockCameraModelName, { extensionId: "", modelBuilder: () => new MockCameraModel() }],
    ]);

    const result = selectCameraModel(mockCameraInfo, mockCameraModels);

    expect(result).toBeInstanceOf(MockCameraModel);
  });

  it("should default to PinholeCameraModel when distortion_model not found", () => {
    const mockCameraInfo = createCameraInfo();
    const mockCameraModels = new Map([
      ["TestModel", { extensionId: "", modelBuilder: () => new MockCameraModel() }],
    ]);

    const result = selectCameraModel(mockCameraInfo, mockCameraModels);

    expect(result).toBeInstanceOf(PinholeCameraModel);
  });

  it("should select the built-in EquidistantCameraModel", () => {
    const info = createCameraInfo({
      distortion_model: "equidistant",
      D: [0.1, -0.02, 0.001, 0],
      P: [600, 0, 320, 0, 0, 600, 240, 0, 0, 0, 1, 0],
      width: 640,
      height: 480,
    });
    const result = selectCameraModel(info, new Map());
    expect(result).toBeInstanceOf(EquidistantCameraModel);
  });

  it("should select the built-in MeiCameraModel", () => {
    const info = createCameraInfo({
      distortion_model: "mei",
      D: [0.1, -0.02, 0.001, 0.0005],
      P: [600, 0, 320, 0, 0, 600, 240, 0, 0, 0, 1, 0],
      width: 640,
      height: 480,
    });
    const result = selectCameraModel(info, new Map());
    expect(result).toBeInstanceOf(MeiCameraModel);
  });

  it("should prefer extension-registered models over built-in ones", () => {
    const info = createCameraInfo({ distortion_model: "equidistant" });
    const result = selectCameraModel(
      info,
      new Map([["equidistant", { extensionId: "", modelBuilder: () => new MockCameraModel() }]]),
    );
    expect(result).toBeInstanceOf(MockCameraModel);
  });

  it("should still throw for unknown distortion models", () => {
    const info = createCameraInfo({ distortion_model: "foo" });
    expect(() => selectCameraModel(info, new Map())).toThrow(
      'Unrecognized distortion_model "foo"',
    );
  });
});
