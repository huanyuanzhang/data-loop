// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { LinePrimitive, LineType, SceneEntity } from "@foxglove/schemas";
import * as THREE from "three";

import { toNanoSec } from "@lichtblick/rostime";
import { SmoothPolyline, type GradientStop } from "@lichtblick/threepro";

import { RenderablePrimitive } from "./RenderablePrimitive";
import type { IRenderer } from "../../IRenderer";
import { makeRgba, stringToRgba } from "../../color";
import { LayerSettingsEntity } from "../../settings";

const tempRgba = makeRgba();
const tempColor = new THREE.Color();

/** RenderableLines 组件 */
export class RenderableLines extends RenderablePrimitive {
  #lines: SmoothLinePrimitiveRenderable[] = [];
  public constructor(renderer: IRenderer) {
    super("", renderer);
  }

  #updateLines(lines: LinePrimitive[]) {
    this.clear();

    let idx = 0;
    for (idx; idx < lines.length; idx++) {
      const primitive = lines[idx]!;
      if (primitive.points.length === 0) {
        continue;
      }
      let lineRenderable = this.#lines[idx];
      if (lineRenderable == undefined) {
        lineRenderable = new SmoothLinePrimitiveRenderable(this.renderer.input.canvasSize);
        this.#lines.push(lineRenderable);
      }
      lineRenderable.setPrimitive(primitive);
      lineRenderable.setSettings(this.userData.settings);

      lineRenderable.update();

      lineRenderable.position.set(
        primitive.pose.position.x,
        primitive.pose.position.y,
        primitive.pose.position.z,
      );
      lineRenderable.quaternion.set(
        primitive.pose.orientation.x,
        primitive.pose.orientation.y,
        primitive.pose.orientation.z,
        primitive.pose.orientation.w,
      );
      this.add(lineRenderable);
    }
  }

  public override dispose(): void {
    for (const line of this.#lines) {
      line.dispose();
      line.removeFromParent();
    }
    this.clear();
    this.#lines.length = 0;
  }

  public override update(
    topic: string | undefined,
    entity: SceneEntity | undefined,
    settings: LayerSettingsEntity,
    receiveTime: bigint,
  ): void {
    super.update(topic, entity, settings, receiveTime);
    if (entity) {
      const lifetimeNs = toNanoSec(entity.lifetime);
      this.userData.expiresAt = lifetimeNs === 0n ? undefined : receiveTime + lifetimeNs;
      this.#updateLines(entity.lines);
    }
  }

  public updateSettings(settings: LayerSettingsEntity): void {
    this.update(this.userData.topic, this.userData.entity, settings, this.userData.receiveTime);
  }
}

class SmoothLinePrimitiveRenderable extends THREE.Object3D {
  #polyline: SmoothPolyline | undefined;
  #polylines: SmoothPolyline[] | undefined;

  #transparent: boolean = false;
  #primitiveChanged: boolean = true;
  #primitive?: LinePrimitive;

  // 设置
  #colorChanged: boolean = true;
  #color: string | undefined;

  public constructor(_canvasSize: THREE.Vector2) {
    super();
  }

  public setSettings(settings: LayerSettingsEntity): void {
    this.#colorChanged ||= this.#color !== settings.color;
    this.#color = settings.color;
  }

  public setPrimitive(primitive: LinePrimitive): void {
    this.#primitiveChanged ||= this.#primitive !== primitive;
    this.#primitive = primitive;
  }

  public update(): void {
    if (this.#primitive == undefined) {
      this.visible = false;
      return;
    }
    this.visible = true;

    const isLoop = this.#primitive.type === LineType.LINE_LOOP;
    const isSegments = this.#primitive.type === LineType.LINE_LIST;
    const useIndices = this.#primitive.indices.length > 0;

    const pts = this.#getPoints3D({ isLoop, useIndices });
    if (pts.length < 2) {
      this.visible = false;
      return;
    }

    if (this.#primitiveChanged) {
      this.#cleanupPolylines();

      if (isSegments) {
        this.#polylines = [];
        for (let i = 0; i < pts.length; i += 2) {
          if (i + 1 >= pts.length) {
            break;
          }
          const segPts: [number, number, number][] = [pts[i]!, pts[i + 1]!];
          const sp = this.#createPolyline(segPts);
          this.#polylines.push(sp);
          this.add(sp as unknown as THREE.Object3D);
        }
      } else {
        this.#polyline = this.#createPolyline(pts);
        this.#polyline.mesh.renderOrder = Math.round(
          (pts.reduce((s, p) => s + p[2], 0) / pts.length) * 1000,
        );
        this.add(this.#polyline as unknown as THREE.Object3D);
      }
    }

    if (this.#colorChanged || this.#primitiveChanged) {
      const singleColor = this.#color
        ? stringToRgba(tempRgba, this.#color)
        : this.#primitive.colors.length === 0
          ? this.#primitive.color
          : undefined;

      if (singleColor != undefined) {
        const polys = this.#allPolylines();
        for (const sp of polys) {
          tempColor.setRGB(singleColor.r, singleColor.g, singleColor.b).convertSRGBToLinear();
          sp.setStrokeColorLinear(tempColor.r, tempColor.g, tempColor.b, singleColor.a);
          sp.setGradient(undefined);
        }
      } else if (this.#primitive.colors.length >= 2) {
        const gradient = this.#buildGradient(pts);
        const polys = this.#allPolylines();
        for (const sp of polys) {
          sp.setGradient(gradient);
          sp.setStrokeColorLinear(1, 1, 1, this.#primitive.color.a);
          const opacity = sp.material.uniforms.u_Opacity;
          if (opacity) {
            opacity.value = this.#primitive.color.a;
          }
        }
      } else if (this.#primitive.colors.length === 1) {
        const c = this.#primitive.colors[0]!;
        const polys = this.#allPolylines();
        for (const sp of polys) {
          tempColor.setRGB(c.r, c.g, c.b).convertSRGBToLinear();
          sp.setStrokeColorLinear(tempColor.r, tempColor.g, tempColor.b, c.a);
          sp.setGradient(undefined);
        }
      } else {
        const c = this.#primitive.color;
        const polys = this.#allPolylines();
        for (const sp of polys) {
          tempColor.setRGB(c.r, c.g, c.b).convertSRGBToLinear();
          sp.setStrokeColorLinear(tempColor.r, tempColor.g, tempColor.b, c.a);
          sp.setGradient(undefined);
        }
      }

      this.#updateMaterial();
    }

    this.#primitiveChanged = false;
    this.#colorChanged = false;
  }

  #getPoints3D({
    isLoop,
    useIndices,
  }: {
    isLoop: boolean;
    useIndices: boolean;
  }): [number, number, number][] {
    if (this.#primitive == undefined) {
      return [];
    }

    if (useIndices) {
      const result: [number, number, number][] = this.#primitive.indices.map(
        (idx) => {
          const p = this.#primitive!.points[idx]!;
          return [p.x, p.y, p.z];
        },
      );
      if (isLoop && result.length > 0) {
        result.push([...result[0]!]);
      }
      return result;
    }

    const result: [number, number, number][] = this.#primitive.points.map(
      (p) => [p.x, p.y, p.z],
    );
    if (isLoop && result.length > 0) {
      result.push([...result[0]!]);
    }
    return result;
  }

  #createPolyline(pts: [number, number, number][]): SmoothPolyline {
    const p = this.#primitive!;
    const sp = new SmoothPolyline({
      points: pts,
      stroke: "#ffffff",
      strokeWidth: Math.max(p.thickness, 0.001),
      widthMode: p.scale_invariant ? "screen" : "world",
      minPixelWidth: p.scale_invariant ? 0 : 1.5,
      lineJoin: "round",
      lineCap: "butt",
    });
    sp.mesh.frustumCulled = false;
    return sp;
  }

  #allPolylines(): SmoothPolyline[] {
    const result: SmoothPolyline[] = [];
    if (this.#polyline) {
      result.push(this.#polyline);
    }
    if (this.#polylines) {
      for (const sp of this.#polylines) {
        result.push(sp);
      }
    }
    return result;
  }

  #updateMaterial() {
    if (this.#primitive == undefined) {
      return;
    }
    const polys = this.#allPolylines();
    for (const sp of polys) {
      const newWidth = Math.max(this.#primitive.thickness, 0.001);
      if (sp.strokeWidth !== newWidth) {
        sp.strokeWidth = newWidth;
        sp.rebuildGeometry();
      }
      if (sp.material.transparent !== this.#transparent) {
        sp.material.transparent = this.#transparent;
        sp.material.needsUpdate = true;
      }
      sp.material.depthWrite = !this.#transparent;
    }
  }

  #buildGradient(pts: [number, number, number][]): GradientStop[] {
    if (this.#primitive == undefined) {
      return [];
    }
    const stops: GradientStop[] = [];
    let cumLen = 0;
    for (let i = 0; i < pts.length; i++) {
      if (i > 0) {
        const dx = pts[i]![0] - pts[i - 1]![0];
        const dy = pts[i]![1] - pts[i - 1]![1];
        const dz = pts[i]![2] - pts[i - 1]![2];
        cumLen += Math.hypot(dx, dy, dz);
      }
      const c = this.#primitive.colors[i] ?? this.#primitive.color;
      const hex = `#${Math.round(c.r * 255).toString(16).padStart(2, "0")}${Math.round(c.g * 255).toString(16).padStart(2, "0")}${Math.round(c.b * 255).toString(16).padStart(2, "0")}`;
      stops.push({ offset: cumLen, color: hex });
    }
    return stops;
  }

  #cleanupPolylines(): void {
    if (this.#polyline) {
      this.#polyline.dispose();
      this.#polyline.removeFromParent();
      this.#polyline = undefined;
    }
    if (this.#polylines) {
      for (const sp of this.#polylines) {
        sp.dispose();
        sp.removeFromParent();
      }
      this.#polylines = undefined;
    }
  }

  public dispose(): void {
    this.#cleanupPolylines();
  }
}
