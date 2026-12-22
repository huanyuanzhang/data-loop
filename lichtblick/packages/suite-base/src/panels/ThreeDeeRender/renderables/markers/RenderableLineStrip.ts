// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as THREE from "three";

import { SmoothPolyline, type GradientStop } from "@lichtblick/threepro";

import { RenderableMarker } from "./RenderableMarker";
import { makeLinePickingMaterial, markerHasTransparency } from "./materials";
import type { IRenderer } from "../../IRenderer";
import { Marker } from "../../ros";

const tempColor = new THREE.Color();
const tempVertexColor = new THREE.Color();
const RIBBON_LINE_MESH_RESOURCE = "dviz://line/ribbon";
const EM_LANE_OVERLAY_RENDER_ORDER = 10_000;
const EM_LANE_OVERLAY_NAMESPACES = new Set([
  "lane_mark",
  "emergency_lane",
  "lane_center",
  "left_boundary",
  "right_boundary",
]);
const LANE_LIKE_NAMESPACES = new Set([
  "lane",
  "lane_mark",
  "emergency_lane",
  "lane_center",
  "left_boundary",
  "right_boundary",
  "center",
  "current_lane",
  "other_lane",
]);

function lineJoinForMarker(): "miter" {
  // EM lane overlays are thin screen-space lines and update at perception frequency. Miter joins
  // preserve their visual shape while avoiding two round fans at every interior point. Dynamic
  // paths can also contain hundreds of points; miter joins retain centerline/width and fall back
  // to bevel at the material miter limit.
  return "miter";
}

function isEmLaneOverlayLine(topic: string, marker: Marker): boolean {
  return topic.includes("em/lanes") && EM_LANE_OVERLAY_NAMESPACES.has(marker.ns);
}

function widthModeForMarker(topic: string, marker: Marker): "world" | "screen" {
  return isEmLaneOverlayLine(topic, marker) ? "screen" : "world";
}

function strokeWidthForMarker(topic: string, marker: Marker): number {
  if (isEmLaneOverlayLine(topic, marker)) {
    return Math.max(marker.scale.x * 16, marker.ns === "lane_center" ? 2.0 : 2.5);
  }
  return Math.max(marker.scale.x, 0.001);
}

function minPixelWidthForMarker(marker: Marker): number {
  if (LANE_LIKE_NAMESPACES.has(marker.ns)) {
    return 2.0;
  }
  return 1.5;
}

function dashArrayForMarker(marker: Marker): number[] | undefined {
  const dashLength = marker.scale.y;
  const gapLength = marker.scale.z;
  if (dashLength > 0 && gapLength > 0) {
    return [dashLength, gapLength];
  }
  return undefined;
}

function usesRibbonRendering(marker: Marker): boolean {
  return marker.mesh_resource === RIBBON_LINE_MESH_RESOURCE;
}

function pointsEqual(
  markerPoints: readonly { x: number; y: number; z: number }[],
  polylinePoints: readonly [number, number, number][],
): boolean {
  if (markerPoints.length !== polylinePoints.length) {
    return false;
  }
  return markerPoints.every((point, index) => {
    const polylinePoint = polylinePoints[index]!;
    return (
      point.x === polylinePoint[0] && point.y === polylinePoint[1] && point.z === polylinePoint[2]
    );
  });
}

function colorsEqual(
  previousColors: readonly { r: number; g: number; b: number; a: number }[] | undefined,
  colors: readonly { r: number; g: number; b: number; a: number }[],
): boolean {
  if (previousColors == undefined || previousColors.length !== colors.length) {
    return false;
  }
  return colors.every((color, index) => {
    const previousColor = previousColors[index]!;
    return (
      color.r === previousColor.r &&
      color.g === previousColor.g &&
      color.b === previousColor.b &&
      color.a === previousColor.a
    );
  });
}

/** RenderableLineStrip 组件 */
export class RenderableLineStrip extends RenderableMarker {
  #polyline: SmoothPolyline;
  #pickingMaterial: THREE.ShaderMaterial;
  #nativeGeometry = new THREE.BufferGeometry();
  #nativeLineMaterial = new THREE.LineBasicMaterial({ vertexColors: true });
  #nativeDashedMaterial = new THREE.LineDashedMaterial({ vertexColors: true });
  #nativeLine: THREE.Line;
  #prevGradientColors: readonly { r: number; g: number; b: number; a: number }[] | undefined;
  #geometryDirty = false;
  #prevLineWidth: number = 0;
  #prevTransparent: boolean = false;
  #prevRenderOnTop: boolean = false;

  #flushGeometry = (): void => {
    if (this.#geometryDirty) {
      this.#polyline.buildGeometry();
      this.#geometryDirty = false;
    }
  };

  public constructor(
    topic: string,
    marker: Marker,
    receiveTime: bigint | undefined,
    renderer: IRenderer,
  ) {
    super(topic, marker, receiveTime, renderer);

    const options = { resolution: renderer.input.canvasSize, worldUnits: true };
    const pickingLineWidth = strokeWidthForMarker(topic, marker) * 1.2;
    this.#pickingMaterial = makeLinePickingMaterial(pickingLineWidth, options);

    this.#polyline = new SmoothPolyline({
      points: [],
      stroke: "#ffffff",
      strokeWidth: strokeWidthForMarker(topic, marker),
      widthMode: widthModeForMarker(topic, marker),
      minPixelWidth: minPixelWidthForMarker(marker),
      lineJoin: lineJoinForMarker(),
      lineCap: "butt",
    });
    this.#polyline.mesh.userData.pickingMaterial = this.#pickingMaterial;
    this.add(this.#polyline as unknown as THREE.Object3D);

    this.#nativeLine = new THREE.Line(this.#nativeGeometry, this.#nativeLineMaterial);
    this.#nativeLine.frustumCulled = false;
    this.add(this.#nativeLine);

    // Message handlers can update the same marker more than once between renderer frames. Defer
    // the expensive ribbon construction until the renderer's startFrame event so one line is
    // rebuilt at most once per frame.
    renderer.on("startFrame", this.#flushGeometry);
    this.update(marker, receiveTime);
    this.#flushGeometry();
  }

  public override dispose(): void {
    this.renderer.off("startFrame", this.#flushGeometry);
    this.#polyline.dispose();
    this.#pickingMaterial.dispose();
    this.#nativeGeometry.dispose();
    this.#nativeLineMaterial.dispose();
    this.#nativeDashedMaterial.dispose();
    super.dispose();
  }

  public override update(
    newMarker: Marker,
    receiveTime: bigint | undefined,
    messageTime?: bigint,
  ): void {
    super.update(newMarker, receiveTime, messageTime);
    const marker = this.userData.marker;

    const pointsLength = marker.points.length;
    const widthMode = widthModeForMarker(this.userData.topic, marker);
    const lineWidth = strokeWidthForMarker(this.userData.topic, marker);
    const transparent = markerHasTransparency(marker);
    const renderOnTop = isEmLaneOverlayLine(this.userData.topic, marker);
    const minPixelWidth = minPixelWidthForMarker(marker);
    const dashArray = dashArrayForMarker(marker);
    const useSmoothPolyline = usesRibbonRendering(marker);

    if (pointsLength === 0) {
      this.#polyline.visible = false;
      this.#nativeLine.visible = false;
      return;
    }
    this.#polyline.visible = useSmoothPolyline;
    this.#nativeLine.visible = !useSmoothPolyline;

    if (!useSmoothPolyline) {
      this.#updateNativeLine(marker, { transparent, renderOnTop, dashArray });
      return;
    }

    // Avoid allocating point tuples and a serialized point key when the marker data is unchanged.
    const pointsChanged = !pointsEqual(marker.points, this.#polyline.points);
    const pts = pointsChanged
      ? marker.points.map((p): [number, number, number] => [p.x, p.y, p.z])
      : this.#polyline.points;
    const nextJoin = lineJoinForMarker();
    const joinChanged = this.#polyline.lineJoin !== nextJoin;
    this.#polyline.setWidthMode(widthMode);
    if (joinChanged) {
      this.#polyline.lineJoin = nextJoin;
    }
    const avgZ = pts.reduce((s, p) => s + p[2], 0) / pts.length;
    if (pointsChanged || joinChanged) {
      this.#polyline.strokeWidth = lineWidth;
      this.#polyline.setMinPixelWidth(minPixelWidth);
      this.#polyline.setPoints(pts, { deferGeometry: true, takeOwnership: true });
      this.#geometryDirty = true;
    } else if (lineWidth !== this.#prevLineWidth) {
      this.#polyline.strokeWidth = lineWidth;
      this.#polyline.setMinPixelWidth(minPixelWidth);
      this.#geometryDirty = true;
    } else {
      this.#polyline.setMinPixelWidth(minPixelWidth);
    }
    this.#polyline.setDash(dashArray ?? []);
    this.#polyline.mesh.renderOrder = renderOnTop
      ? EM_LANE_OVERLAY_RENDER_ORDER + marker.id
      : Math.round(avgZ * 1000);

    if (lineWidth !== this.#prevLineWidth) {
      this.#prevLineWidth = lineWidth;
      this.#pickingMaterial.uniforms.linewidth!.value = lineWidth * 1.2;
      this.#pickingMaterial.needsUpdate = true;
    }

    this.#polyline.material.transparent = transparent;
    this.#polyline.material.depthTest = !renderOnTop;
    this.#polyline.material.depthWrite = !renderOnTop && !transparent;
    if (transparent !== this.#prevTransparent || renderOnTop !== this.#prevRenderOnTop) {
      this.#prevTransparent = transparent;
      this.#prevRenderOnTop = renderOnTop;
      this.#polyline.material.needsUpdate = true;
    }

    const useGradient = marker.colors.length >= 2 && marker.colors.length === pointsLength;
    if (useGradient) {
      if (pointsChanged || !colorsEqual(this.#prevGradientColors, marker.colors)) {
        const gradient = this.#buildGradient(marker, pointsLength, pts);
        this.#polyline.setGradient(gradient);
        this.#prevGradientColors = marker.colors;
      }
      this.#polyline.setStrokeColorLinear(1, 1, 1, marker.color.a);
      this.#polyline.material.uniforms.u_Opacity!.value = marker.color.a;
    } else {
      this.#prevGradientColors = undefined;
      this.#polyline.setGradient(undefined);
      const c = marker.color;
      tempColor.setRGB(c.r, c.g, c.b).convertSRGBToLinear();
      this.#polyline.setStrokeColorLinear(tempColor.r, tempColor.g, tempColor.b, c.a);
    }
  }

  #updateNativeLine(
    marker: Marker,
    options: {
      transparent: boolean;
      renderOnTop: boolean;
      dashArray: number[] | undefined;
    },
  ): void {
    const { transparent, renderOnTop, dashArray } = options;
    const positions = new Float32Array(marker.points.length * 3);
    const colors = new Float32Array(marker.points.length * 3);
    let avgZ = 0;
    let opacity = marker.color.a;
    const useVertexColors = marker.colors.length >= marker.points.length;

    for (let i = 0; i < marker.points.length; i++) {
      const point = marker.points[i]!;
      const offset = i * 3;
      positions[offset] = point.x;
      positions[offset + 1] = point.y;
      positions[offset + 2] = point.z;
      avgZ += point.z;

      const color = useVertexColors ? marker.colors[i]! : marker.color;
      tempVertexColor.setRGB(color.r, color.g, color.b).convertSRGBToLinear();
      colors[offset] = tempVertexColor.r;
      colors[offset + 1] = tempVertexColor.g;
      colors[offset + 2] = tempVertexColor.b;
      if (useVertexColors) {
        opacity = Math.min(opacity, color.a);
      }
    }

    // Native THREE.Line avoids CPU ribbon triangulation. Dispose before replacing attributes so
    // Three.js releases the previous WebGL buffers when the marker point count changes.
    this.#nativeGeometry.dispose();
    this.#nativeGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.#nativeGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.#nativeGeometry.setDrawRange(0, marker.points.length);

    const material = dashArray != undefined ? this.#nativeDashedMaterial : this.#nativeLineMaterial;
    if (dashArray != undefined) {
      this.#nativeDashedMaterial.dashSize = dashArray[0]!;
      this.#nativeDashedMaterial.gapSize = dashArray[1]!;
      this.#nativeLine.computeLineDistances();
    }
    const materialStateChanged =
      material.transparent !== transparent ||
      material.depthTest !== !renderOnTop ||
      material.depthWrite !== (!renderOnTop && !transparent);
    material.opacity = opacity;
    material.transparent = transparent;
    material.depthTest = !renderOnTop;
    material.depthWrite = !renderOnTop && !transparent;
    if (materialStateChanged) {
      material.needsUpdate = true;
    }
    this.#nativeLine.material = material;
    this.#nativeLine.renderOrder = renderOnTop
      ? EM_LANE_OVERLAY_RENDER_ORDER + marker.id
      : Math.round((avgZ / marker.points.length) * 1000);
  }

  #buildGradient(
    marker: Marker,
    pointsLength: number,
    pts: [number, number, number][],
  ): GradientStop[] {
    const stops: GradientStop[] = [];
    let cumLen = 0;
    for (let i = 0; i < pointsLength; i++) {
      if (i > 0) {
        const dx = pts[i]![0] - pts[i - 1]![0];
        const dy = pts[i]![1] - pts[i - 1]![1];
        const dz = pts[i]![2] - pts[i - 1]![2];
        cumLen += Math.hypot(dx, dy, dz);
      }
      const c = marker.colors[i] ?? marker.color;
      const hex = `#${Math.round(c.r * 255)
        .toString(16)
        .padStart(2, "0")}${Math.round(c.g * 255)
        .toString(16)
        .padStart(2, "0")}${Math.round(c.b * 255)
        .toString(16)
        .padStart(2, "0")}`;
      stops.push({ offset: cumLen, color: hex });
    }
    return stops;
  }
}
