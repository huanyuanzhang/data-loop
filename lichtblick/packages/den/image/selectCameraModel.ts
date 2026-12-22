// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件实现 selectCameraModel 相关能力，是当前目录中的具体模块实现。

import { CameraInfo, ICameraModel, CameraModelBuilder } from "@lichtblick/suite";

import { EquidistantCameraModel } from "./EquidistantCameraModel";
import { MeiCameraModel } from "./MeiCameraModel";
import { PinholeCameraModel } from "./PinholeCameraModel";
import { CameraModelsMap } from "./types";

/**
 * Built-in camera models beyond the pinhole fallback. Extension-registered
 * models (passed via `cameraModels`) take precedence; unknown models keep the
 * existing error path through PinholeCameraModel.
 */
const BUILTIN_CAMERA_MODELS: Readonly<Record<string, CameraModelBuilder>> = {
  equidistant: (info) => new EquidistantCameraModel(info),
  mei: (info) => new MeiCameraModel(info),
};

export const selectCameraModel = (
  cameraInfo: CameraInfo,
  cameraModels: CameraModelsMap,
): ICameraModel => {
  const cameraModel = cameraModels.get(cameraInfo.distortion_model);
  if (cameraModel) {
    return cameraModel.modelBuilder(cameraInfo);
  }
  const builtinModel = BUILTIN_CAMERA_MODELS[cameraInfo.distortion_model];
  if (builtinModel) {
    return builtinModel(cameraInfo);
  }
  return new PinholeCameraModel(cameraInfo);
};
