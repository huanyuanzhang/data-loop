// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as THREE from "three";

import { Label } from "@lichtblick/three-text";

import { RenderableMarker } from "./RenderableMarker";
import type { Renderer } from "../../Renderer";
import { getLuminance, SRGBToLinear } from "../../color";
import { Marker } from "../../ros";

const LABEL_SCREEN_EDGE_OFFSET = 15;
// 全局模式强制转换尺寸单位时，scale.z 会被 shader 按目标空间解释：
// 世界尺寸（米）强制转屏幕固定 → 0.4m 变 0.4px 不可见，回退到默认屏幕字号；
// 屏幕固定（像素）强制转世界尺寸 → 12px 变 12m 巨型标签，回退到默认世界字号
// 两者均可通过 scene.labelScreenFontSize / scene.labelWorldFontSize 覆盖
export const DEFAULT_LABEL_SCREEN_FONT_SIZE = 16;
export const DEFAULT_LABEL_WORLD_FONT_SIZE = 2;
const tempLabelWorldPosition = new THREE.Vector3();
const tempLabelTargetWorldPosition = new THREE.Vector3();
const tempCameraRight = new THREE.Vector3();
const tempCameraUp = new THREE.Vector3();
const tempCameraQuaternion = new THREE.Quaternion();

/** RenderableTextViewFacing 组件 */
export class RenderableTextViewFacing extends RenderableMarker {
  #label: Label;
  #appliedScaleInvariant = false;
  #appliedFontSize = -1;

  public constructor(
    topic: string,
    marker: Marker,
    receiveTime: bigint | undefined,
    renderer: Renderer,
  ) {
    super(topic, marker, receiveTime, renderer);

    this.#label = renderer.labelPool.acquire();
    this.#label.setBillboard(true);

    this.add(this.#label);
    this.update(marker, receiveTime);
  }

  // scene.labelScaleMode 双向覆盖："screen" 全部屏幕固定，"world" 全部随相机缩放，
  // "auto"（默认）沿用各标签自身的 scale_invariant。
  // 覆盖模式下若配置了统一字号则应用到所有标签，否则原生标签保留自身字号、
  // 被强制转换的标签使用默认字号
  #resolveLabelScale(marker: Marker): { scaleInvariant: boolean; fontSize: number } {
    const scene = this.renderer.config.scene;
    const mode = scene.labelScaleMode ?? "auto";
    const ownInvariant = marker.scale_invariant ?? false;
    if (mode === "screen") {
      return {
        scaleInvariant: true,
        fontSize:
          marker.label_screen_font_size ??
          scene.labelScreenFontSize ??
          (ownInvariant ? marker.scale.z : DEFAULT_LABEL_SCREEN_FONT_SIZE),
      };
    }
    if (mode === "world") {
      return {
        scaleInvariant: false,
        fontSize:
          marker.label_world_font_size ??
          scene.labelWorldFontSize ??
          (ownInvariant ? DEFAULT_LABEL_WORLD_FONT_SIZE : marker.scale.z),
      };
    }
    return { scaleInvariant: ownInvariant, fontSize: marker.scale.z };
  }

  #applyLabelScale(marker: Marker, force = false): void {
    const { scaleInvariant, fontSize } = this.#resolveLabelScale(marker);
    if (
      !force &&
      scaleInvariant === this.#appliedScaleInvariant &&
      fontSize === this.#appliedFontSize
    ) {
      return;
    }
    this.#label.setLineHeight(fontSize);
    this.#label.setSizeAttenuation(!scaleInvariant);
    // A screen-right label uses its left edge as the anchor, so its text can never overlap
    // the marker it annotates. Other labels retain their existing anchor semantics.
    this.#label.setAnchorPoint(marker.label_screen_right ? 0 : scaleInvariant ? 1 : 0.5, 0.5);
    this.#appliedScaleInvariant = scaleInvariant;
    this.#appliedFontSize = fontSize;
  }

  public override dispose(): void {
    this.renderer.labelPool.release(this.#label);
  }

  public override update(
    newMarker: Marker,
    receiveTime: bigint | undefined,
    messageTime?: bigint,
  ): void {
    super.update(newMarker, receiveTime, messageTime);
    const marker = this.userData.marker;

    this.#label.setText(marker.text);
    this.#label.mesh.renderOrder = marker.label_render_order ?? 0;
    const alpha = marker.color.a;
    this.#label.setColor(
      SRGBToLinear(marker.color.r),
      SRGBToLinear(marker.color.g),
      SRGBToLinear(marker.color.b),
      alpha,
    );

    const foregroundIsDark = getLuminance(marker.color.r, marker.color.g, marker.color.b) < 0.5;
    const backgroundAlpha = marker.label_background_alpha ?? alpha;
    if (foregroundIsDark) {
      this.#label.setBackgroundColor(1, 1, 1, backgroundAlpha);
    } else {
      this.#label.setBackgroundColor(0, 0, 0, backgroundAlpha);
    }
    // markerHelpers.makeText() stores text size in scale.z for both world-space
    // and screen-space labels; scale_invariant chooses how that size is interpreted.
    this.#applyLabelScale(marker, true);
    this.#label.userData.pose = marker.pose;
  }

  public startFrame(_currentTime: bigint, _renderFrameId: string, _fixedFrameId: string): void {
    const marker = this.userData.marker;
    // update() 只在新消息到达时触发，模式切换需要对已存在的标签每帧检测并实时生效
    this.#applyLabelScale(marker);
    const placeToScreenRight = marker.label_screen_right ?? false;
    const screenOffset = marker.label_screen_offset;
    const screenOffsetX = screenOffset?.x ?? 0;
    const screenOffsetY = screenOffset?.y ?? 0;
    if (
      !this.#appliedScaleInvariant &&
      !placeToScreenRight &&
      screenOffsetX === 0 &&
      screenOffsetY === 0
    ) {
      this.#label.position.set(0, 0, 0);
      return;
    }

    const camera = this.renderer.cameraHandler.getActiveCamera();
    const canvasWidth = Math.max(1, this.renderer.input.canvasSize.x);

    this.getWorldPosition(tempLabelWorldPosition);
    tempLabelWorldPosition.applyMatrix4(camera.matrixWorldInverse);

    let worldUnitsPerPixel = 0;
    if (camera instanceof THREE.PerspectiveCamera) {
      const depth = Math.max(0.001, -tempLabelWorldPosition.z);
      const visibleHeight =
        (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / camera.zoom;
      const visibleWidth = visibleHeight * camera.aspect;
      worldUnitsPerPixel = visibleWidth / canvasWidth;
    } else if (camera instanceof THREE.OrthographicCamera) {
      const visibleWidth = (camera.right - camera.left) / camera.zoom;
      worldUnitsPerPixel = visibleWidth / canvasWidth;
    }

    if (worldUnitsPerPixel <= 0) {
      this.#label.position.set(0, 0, 0);
      return;
    }

    camera.getWorldQuaternion(tempCameraQuaternion);
    tempCameraRight
      .set((placeToScreenRight ? LABEL_SCREEN_EDGE_OFFSET : 0) + screenOffsetX, 0, 0)
      .applyQuaternion(tempCameraQuaternion)
      .multiplyScalar(worldUnitsPerPixel);
    tempCameraUp
      .set(0, screenOffsetY, 0)
      .applyQuaternion(tempCameraQuaternion)
      .multiplyScalar(worldUnitsPerPixel);
    tempLabelTargetWorldPosition.copy(tempLabelWorldPosition).applyMatrix4(camera.matrixWorld);
    tempLabelTargetWorldPosition.add(tempCameraRight);
    tempLabelTargetWorldPosition.add(tempCameraUp);
    this.worldToLocal(tempLabelTargetWorldPosition);
    this.#label.position.copy(tempLabelTargetWorldPosition);
  }
}
