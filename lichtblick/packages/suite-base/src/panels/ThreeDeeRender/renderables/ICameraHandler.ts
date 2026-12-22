// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/
import * as THREE from "three";

import { SceneExtension } from "@lichtblick/suite-base/panels/ThreeDeeRender/SceneExtension";

import type { ViewHelper } from "./ViewHelper";
import { CameraState } from "../camera";

/** ICameraHandler 类型 */
export interface ICameraHandler extends SceneExtension {
  /**
   * 获取active camera to use for rendering scene
   * */
  getActiveCamera(): THREE.PerspectiveCamera | THREE.OrthographicCamera;
  /**
   * 设置camera state
   * @param state - new camera state
   */
  setCameraState(state: CameraState | undefined): void;
  /**
   * 获取state of camera if interface mode supports it, otherwise undefined
   */
  getCameraState(): CameraState | undefined;
  /**
   * 用于update aspect ratio of camera when necessary
   * @param width - width of render canvas in CSS pixels
   * @param height - height of render canvas in CSS pixels
   * @param pixelRatio - device pixel ratio (device pixels per CSS pixel)
   */
  handleResize(width: number, height: number, pixelRatio: number): void;
  /**
   * 获取ViewHelper gizmo（视角辅助组件），用于右下角快速切换视角。
   * 仅在 3D 模式下可用，图像模式下返回 undefined。
   */
  getViewHelper?(): ViewHelper | undefined;
}
