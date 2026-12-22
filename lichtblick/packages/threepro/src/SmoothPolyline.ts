// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as THREE from "three";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type LineCap = "butt" | "round" | "square";
export type LineJoin = "miter" | "round" | "bevel";
export type StrokeWidthMode = "world" | "screen";

export interface GradientStop {
  offset: number;
  color: string;
}

export interface SmoothPolylineConfig {
  points: ([number, number] | [number, number, number])[];
  stroke?: string;
  strokeWidth?: number;
  widthMode?: StrokeWidthMode;
  minPixelWidth?: number;
  strokeOpacity?: number;
  opacity?: number;
  zIndex?: number;
  lineCap?: LineCap;
  lineJoin?: LineJoin;
  strokeMiterlimit?: number;
  dashArray?: number[];
  dashOffset?: number;
  gradient?: GradientStop[];
}

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------

const VERT = /* glsl */ `
attribute vec3 a_Position;
attribute vec3 a_Center;
attribute float a_SideA;
attribute float a_SideB;
attribute float a_Travel;

uniform vec2 u_Resolution;
uniform float u_WidthMode;
uniform float u_MinPixelWidth;
uniform float u_ZIndex;

varying float v_SideA;
varying float v_SideB;
varying float v_Travel;

float safeW(float w) {
  if (abs(w) < 0.000001) {
    return w < 0.0 ? -0.000001 : 0.000001;
  }
  return w;
}

void main() {
  v_SideA = a_SideA;
  v_SideB = a_SideB;
  v_Travel = a_Travel;

  vec4 centerClip = projectionMatrix * modelViewMatrix * vec4(a_Center, 1.0);
  vec4 expandedClip = projectionMatrix * modelViewMatrix * vec4(a_Position, 1.0);
  vec4 finalClip = expandedClip;

  if (u_WidthMode > 0.5) {
    float centerW = safeW(centerClip.w);
    float expandedW = safeW(expandedClip.w);
    vec2 centerNdc = centerClip.xy / centerW;
    vec2 expandedNdc = expandedClip.xy / expandedW;
    vec2 deltaPx = (expandedNdc - centerNdc) * 0.5 * u_Resolution;
    float deltaLen = length(deltaPx);
    float targetHalfWidthPx = max(abs(a_SideA), abs(a_SideB));

    if (deltaLen > 0.0001) {
      vec2 targetDeltaNdc = (deltaPx / deltaLen) * (2.0 * targetHalfWidthPx / u_Resolution);
      finalClip.xy = (centerNdc + targetDeltaNdc) * centerW;
      finalClip.zw = centerClip.zw;
    } else {
      finalClip = centerClip;
    }
  } else if (u_MinPixelWidth > 0.0) {
    float centerW = safeW(centerClip.w);
    float expandedW = safeW(expandedClip.w);
    vec2 centerNdc = centerClip.xy / centerW;
    vec2 expandedNdc = expandedClip.xy / expandedW;
    vec2 deltaPx = (expandedNdc - centerNdc) * 0.5 * u_Resolution;
    float deltaLen = length(deltaPx);
    float minExpandedHalfWidthPx = 0.5 * u_MinPixelWidth + 1.0;

    if (deltaLen > 0.0001 && deltaLen < minExpandedHalfWidthPx) {
      vec2 targetDeltaNdc = (deltaPx / deltaLen) * (2.0 * minExpandedHalfWidthPx / u_Resolution);
      finalClip.xy = (centerNdc + targetDeltaNdc) * centerW;
      finalClip.zw = centerClip.zw;
    }
  }

  gl_Position = finalClip;
  gl_Position.z += u_ZIndex;
}
`;

const FRAG = /* glsl */ `
#ifdef GL_OES_standard_derivatives
#extension GL_OES_standard_derivatives : enable
#endif

precision highp float;

uniform vec4 u_StrokeColor;
uniform float u_StrokeWidth;
uniform float u_Opacity;
uniform float u_StrokeOpacity;
uniform vec4 u_Dash;
uniform sampler2D u_GradientMap;
uniform float u_TotalLen;
uniform float u_UseGradient;

varying float v_SideA;
varying float v_SideB;
varying float v_Travel;

float antialias(float d) {
  return clamp(d / -fwidth(d), 0.0, 1.0);
}

void main() {
  float hw = u_StrokeWidth * 0.5;
  float distA = abs(v_SideA) - hw;
  float distB = abs(v_SideB) - hw;
  float dist = max(distA, distB);
  float alpha = antialias(dist);

  float dashLen = u_Dash.x;
  float gapLen = u_Dash.y;
  float dashOffset = u_Dash.z;
  if (dashLen + gapLen > 1.0) {
    float period = dashLen + gapLen;
    float t = mod(v_Travel + dashOffset, period);
    float fw = fwidth(t);
    float dashAlpha = smoothstep(dashLen + fw, dashLen - fw, t);
    alpha *= dashAlpha;
  }

  vec4 baseColor = u_StrokeColor;
  if (u_UseGradient > 0.5 && u_TotalLen > 0.001) {
    float gt = clamp(v_Travel / u_TotalLen, 0.0, 1.0);
    baseColor = texture2D(u_GradientMap, vec2(gt, 0.5));
  }
  baseColor.a *= alpha * u_Opacity * u_StrokeOpacity;
  gl_FragColor = baseColor;

  if (gl_FragColor.a < 0.000001) discard;
}
`;

// ---------------------------------------------------------------------------
// Constants & helpers
// ---------------------------------------------------------------------------

// Six segments for a half-circle keeps the maximum chord error small while avoiding a fixed
// twelve-segment fan for every bend. Smaller bends use fewer segments through adaptive tessellation.
const ROUND_SEGMENT_ANGLE = Math.PI / 6;
const GRADIENT_TEXTURE_SIZE = 256;
const WORLD_UP: Pt = [0, 0, 1];
const WORLD_RIGHT: Pt = [1, 0, 0];

type Pt = [number, number, number];
type VertFn = (
  x: number,
  y: number,
  z: number,
  cx: number,
  cy: number,
  cz: number,
  sa: number,
  sb: number,
  t: number,
) => number;
type TriFn = (a: number, b: number, c: number) => void;

// Geometry construction is synchronous, so every polyline can share one reusable scratch arena.
// This avoids allocating several large JS arrays and one direction/normal tuple per segment on
// every marker frame while keeping the retained scratch capacity bounded by the largest line.
const geometryScratch = {
  positions: [] as number[],
  centers: [] as number[],
  sideA: [] as number[],
  sideB: [] as number[],
  travel: [] as number[],
  indices: [] as number[],
  directions: [] as Pt[],
  normals: [] as Pt[],
  cumulativeLengths: [] as number[],
};

function bufferCapacity(required: number): number {
  let capacity = 16;
  while (capacity < required) {
    capacity *= 2;
  }
  return capacity;
}

function gradientsEqual(
  first: GradientStop[] | undefined,
  second: GradientStop[] | undefined,
): boolean {
  if (first === second) {
    return true;
  }
  if (first == undefined || second == undefined || first.length !== second.length) {
    return false;
  }
  let firstMin = Infinity;
  let firstMax = -Infinity;
  let secondMin = Infinity;
  let secondMax = -Infinity;
  for (let i = 0; i < first.length; i++) {
    firstMin = Math.min(firstMin, first[i]!.offset);
    firstMax = Math.max(firstMax, first[i]!.offset);
    secondMin = Math.min(secondMin, second[i]!.offset);
    secondMax = Math.max(secondMax, second[i]!.offset);
  }
  const firstSpan = firstMax - firstMin;
  const secondSpan = secondMax - secondMin;
  const firstRange = firstSpan !== 0 ? firstSpan : 1;
  const secondRange = secondSpan !== 0 ? secondSpan : 1;

  // Gradient baking normalizes offsets to the texture range. Compare the texel occupied by each
  // stop instead of its absolute distance: changing a line's total length does not alter a
  // two-stop gradient, and sub-texel movement cannot produce a meaningful visual difference.
  return first.every((stop, index) => {
    const other = second[index]!;
    const firstTexel = Math.round(
      ((stop.offset - firstMin) / firstRange) * (GRADIENT_TEXTURE_SIZE - 1),
    );
    const secondTexel = Math.round(
      ((other.offset - secondMin) / secondRange) * (GRADIENT_TEXTURE_SIZE - 1),
    );
    return firstTexel === secondTexel && stop.color === other.color;
  });
}

function lineIntersect(pA: Pt, dA: Pt, pB: Pt, dB: Pt): Pt {
  const cross = dA[0] * dB[1] - dA[1] * dB[0];
  if (Math.abs(cross) < 0.0001) {
    return [(pA[0] + pB[0]) / 2, (pA[1] + pB[1]) / 2, (pA[2] + pB[2]) / 2];
  }
  const dx = pB[0] - pA[0],
    dy = pB[1] - pA[1];
  const t = (dx * dB[1] - dy * dB[0]) / cross;
  return [pA[0] + dA[0] * t, pA[1] + dA[1] * t, pA[2] + dA[2] * t];
}

function sd(point: Pt, center: Pt, normal: Pt): number {
  return (
    (point[0] - center[0]) * normal[0] +
    (point[1] - center[1]) * normal[1] +
    (point[2] - center[2]) * normal[2]
  );
}

function computeRibbonNormal(output: Pt, dir: Pt): void {
  let nx = dir[1] * WORLD_UP[2] - dir[2] * WORLD_UP[1];
  let ny = dir[2] * WORLD_UP[0] - dir[0] * WORLD_UP[2];
  let nz = dir[0] * WORLD_UP[1] - dir[1] * WORLD_UP[0];
  let nLen = Math.hypot(nx, ny, nz);
  if (nLen < 0.0001) {
    nx = dir[1] * WORLD_RIGHT[2] - dir[2] * WORLD_RIGHT[1];
    ny = dir[2] * WORLD_RIGHT[0] - dir[0] * WORLD_RIGHT[2];
    nz = dir[0] * WORLD_RIGHT[1] - dir[1] * WORLD_RIGHT[0];
    nLen = Math.hypot(nx, ny, nz);
    if (nLen < 0.0001) {
      output[0] = 1;
      output[1] = 0;
      output[2] = 0;
      return;
    }
  }
  output[0] = nx / nLen;
  output[1] = ny / nLen;
  output[2] = nz / nLen;
}

function parseHexOrRgb(value: string): [number, number, number, number] {
  const trimmed = value.trim();
  const hexMatch = trimmed.match(/^#([0-9a-f]{3,8})$/i);
  if (hexMatch) {
    let hex = hexMatch[1]!;
    if (hex.length === 3) {
      hex = hex[0]! + hex[0]! + hex[1]! + hex[1]! + hex[2]! + hex[2]!;
    }
    if (hex.length === 4) {
      hex = hex[0]! + hex[0]! + hex[1]! + hex[1]! + hex[2]! + hex[2]! + hex[3]! + hex[3]!;
    }
    const r = parseInt(hex.slice(0, 2), 16) / 255;
    const g = parseInt(hex.slice(2, 4), 16) / 255;
    const b = parseInt(hex.slice(4, 6), 16) / 255;
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return [r, g, b, a];
  }
  const rgbMatch = trimmed.match(
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/,
  );
  if (rgbMatch) {
    return [
      parseInt(rgbMatch[1]!, 10) / 255,
      parseInt(rgbMatch[2]!, 10) / 255,
      parseInt(rgbMatch[3]!, 10) / 255,
      rgbMatch[4] != undefined ? parseFloat(rgbMatch[4]) : 1,
    ];
  }
  return [0, 0, 0, 1];
}

function parseHexOrRgbLinear(value: string): [number, number, number, number] {
  const [r, g, b, a] = parseHexOrRgb(value);
  const color = new THREE.Color().setRGB(r, g, b);
  color.convertSRGBToLinear();
  return [color.r, color.g, color.b, a];
}

// ---------------------------------------------------------------------------
// SmoothPolyline
// ---------------------------------------------------------------------------

export class SmoothPolyline extends THREE.Group {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;
  public readonly geometry: THREE.BufferGeometry;

  public points: Pt[];
  public strokeWidth: number;
  public lineCap: LineCap;
  public lineJoin: LineJoin;
  public strokeMiterlimit: number;
  public dashArray: number[];
  public dashOffset: number;
  public gradient: GradientStop[] | undefined;
  public minPixelWidth: number;

  private strokeColor: [number, number, number, number];
  private fallbackGradientTexture: THREE.DataTexture;
  private gradientTexture: THREE.DataTexture | undefined;
  readonly #viewport = new THREE.Vector2(1, 1);
  #widthMode: StrokeWidthMode;

  public constructor(config: SmoothPolylineConfig) {
    super();

    this.points = config.points.map((p) => [p[0], p[1], p.length > 2 ? p[2]! : 0]);
    const sw = config.strokeWidth ?? 1;
    const sc = config.stroke ?? "#000000";
    this.strokeColor = parseHexOrRgbLinear(sc);

    this.strokeWidth = sw;
    this.#widthMode = config.widthMode ?? "world";
    this.minPixelWidth = config.minPixelWidth ?? 0;
    this.lineCap = config.lineCap ?? "butt";
    this.lineJoin = config.lineJoin ?? "miter";
    this.strokeMiterlimit = config.strokeMiterlimit ?? 4;
    this.dashArray = config.dashArray ?? [];
    this.dashOffset = config.dashOffset ?? 0;
    this.gradient = config.gradient;

    const opacity = config.opacity ?? 1;
    const strokeOpacity = config.strokeOpacity ?? 1;
    const zIndex = config.zIndex ?? 0;

    this.geometry = new THREE.BufferGeometry();

    const useGrad = this.gradient != undefined && this.gradient.length >= 2;
    if (useGrad) {
      this.gradientTexture = this.bakeGradientTexture(this.gradient!);
    }

    this.fallbackGradientTexture = new THREE.DataTexture(
      new Uint8Array([255, 255, 255, 255]),
      1,
      1,
    );
    this.fallbackGradientTexture.needsUpdate = true;

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        u_StrokeColor: { value: new THREE.Vector4(...this.strokeColor) },
        u_StrokeWidth: { value: sw },
        u_Opacity: { value: opacity },
        u_StrokeOpacity: { value: strokeOpacity },
        u_Resolution: { value: this.#viewport.clone() },
        u_WidthMode: { value: this.#widthMode === "screen" ? 1.0 : 0.0 },
        u_MinPixelWidth: { value: this.minPixelWidth },
        u_ZIndex: { value: zIndex },
        u_Dash: {
          value: new THREE.Vector4(
            this.dashArray[0] ?? 0,
            this.dashArray[1] ?? 0,
            this.dashOffset,
            0,
          ),
        },
        u_GradientMap: { value: this.gradientTexture ?? this.fallbackGradientTexture },
        u_TotalLen: { value: 0 },
        u_UseGradient: { value: useGrad ? 1.0 : 0.0 },
      },
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.onBeforeRender = (renderer) => {
      renderer.getDrawingBufferSize(this.#viewport);
      const resolution = this.material.uniforms.u_Resolution;
      resolution?.value.copy(this.#viewport);
    };
    this.add(this.mesh);

    if (this.points.length >= 2) {
      this.buildGeometry();
    }
  }

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  public setPoints(
    points: ([number, number] | [number, number, number])[],
    options: { deferGeometry?: boolean; takeOwnership?: boolean } = {},
  ): void {
    // Callers using takeOwnership must provide normalized 3D tuples and stop mutating the array.
    // It is intended for high-frequency adapters that already allocated their own tuple array.
    this.points =
      options.takeOwnership === true
        ? (points as Pt[])
        : points.map((p) => [p[0], p[1], p.length > 2 ? p[2]! : 0]);
    this.pointsVersion++;
    if (options.deferGeometry !== true) {
      this.buildGeometry();
    }
  }

  public setStroke(color: string): void {
    this.strokeColor = parseHexOrRgbLinear(color);
    const strokeColor = this.material.uniforms.u_StrokeColor;
    if (strokeColor) {
      strokeColor.value = new THREE.Vector4(...this.strokeColor);
    }
  }

  public setStrokeColorLinear(r: number, g: number, b: number, a: number): void {
    this.strokeColor[0] = r;
    this.strokeColor[1] = g;
    this.strokeColor[2] = b;
    this.strokeColor[3] = a;
    const strokeColor = this.material.uniforms.u_StrokeColor;
    if (strokeColor) {
      strokeColor.value.set(r, g, b, a);
    }
  }

  public setOpacity(value: number): void {
    const opacity = this.material.uniforms.u_Opacity;
    if (opacity) {
      opacity.value = value;
    }
  }

  public setStrokeOpacity(value: number): void {
    const strokeOpacity = this.material.uniforms.u_StrokeOpacity;
    if (strokeOpacity) {
      strokeOpacity.value = value;
    }
  }

  public setWidthMode(value: StrokeWidthMode): void {
    if (this.#widthMode === value) {
      return;
    }
    this.#widthMode = value;
    const widthMode = this.material.uniforms.u_WidthMode;
    if (widthMode) {
      widthMode.value = value === "screen" ? 1.0 : 0.0;
    }
  }

  public setMinPixelWidth(value: number): void {
    this.minPixelWidth = value;
    const minPixelWidth = this.material.uniforms.u_MinPixelWidth;
    if (minPixelWidth) {
      minPixelWidth.value = value;
    }
  }

  public setDash(dashArray: number[], dashOffset = 0): void {
    this.dashArray = dashArray;
    this.dashOffset = dashOffset;
    const dash = this.material.uniforms.u_Dash;
    if (dash) {
      dash.value.set(dashArray[0] ?? 0, dashArray[1] ?? 0, dashOffset, 0);
    }
  }

  public setGradient(stops: GradientStop[] | undefined): void {
    if (
      gradientsEqual(this.gradient, stops) &&
      (stops == undefined || this.gradientTexture != undefined)
    ) {
      return;
    }

    this.gradient = stops;
    const useGrad = stops != undefined && stops.length >= 2;
    if (useGrad) {
      if (this.gradientTexture) {
        const data = this.gradientTexture.image.data;
        if (this.#writeGradientTextureData(data, stops)) {
          this.gradientTexture.needsUpdate = true;
        }
      } else {
        this.gradientTexture = this.bakeGradientTexture(stops);
      }
      const gradientMap = this.material.uniforms.u_GradientMap;
      if (gradientMap) {
        gradientMap.value = this.gradientTexture;
      }
    } else {
      const gradientMap = this.material.uniforms.u_GradientMap;
      if (gradientMap) {
        gradientMap.value = this.fallbackGradientTexture;
      }
    }
    const useGradient = this.material.uniforms.u_UseGradient;
    if (useGradient) {
      useGradient.value = useGrad ? 1.0 : 0.0;
    }
  }

  public getBounds(): THREE.Box3 {
    if (this.points.length === 0) {
      return new THREE.Box3();
    }

    if (this.#widthMode === "screen") {
      return new THREE.Box3().setFromPoints(
        this.points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      );
    }

    let expansion = 0.5;
    if (this.lineCap === "square") {
      expansion = Math.SQRT1_2;
    }
    if (this.lineJoin === "miter" && expansion < Math.SQRT2 * this.strokeMiterlimit) {
      expansion = Math.SQRT2 * this.strokeMiterlimit;
    }
    const pad = expansion * this.strokeWidth + 1;

    let minX = Infinity,
      minY = Infinity,
      minZ = Infinity,
      maxX = -Infinity,
      maxY = -Infinity,
      maxZ = -Infinity;
    for (const [x, y, z] of this.points) {
      minX = Math.min(minX, x - pad);
      minY = Math.min(minY, y - pad);
      minZ = Math.min(minZ, z - pad);
      maxX = Math.max(maxX, x + pad);
      maxY = Math.max(maxY, y + pad);
      maxZ = Math.max(maxZ, z + pad);
    }
    return new THREE.Box3(new THREE.Vector3(minX, minY, minZ), new THREE.Vector3(maxX, maxY, maxZ));
  }

  public containsPoint(x: number, y: number, z?: number): boolean {
    const hw = this.strokeWidth / 2 + 2;
    for (let i = 1; i < this.points.length; i++) {
      const [x1, y1, z1] = this.points[i - 1]!;
      const [x2, y2, z2] = this.points[i]!;
      const dx = x2 - x1,
        dy = y2 - y1,
        dz = z2 - z1;
      const lenSq = dx * dx + dy * dy + dz * dz;
      if (lenSq < 0.001) {
        continue;
      }
      let t = ((x - x1) * dx + (y - y1) * dy + ((z ?? 0) - z1) * dz) / lenSq;
      t = Math.max(0, Math.min(1, t));
      const px = x1 + t * dx,
        py = y1 + t * dy,
        pz = z1 + t * dz;
      if (Math.hypot(x - px, y - py, (z ?? 0) - pz) <= hw) {
        return true;
      }
    }
    return false;
  }

  public dispose(): void {
    this.material.dispose();
    this.geometry.dispose();
    this.fallbackGradientTexture.dispose();
    if (this.gradientTexture) {
      this.gradientTexture.dispose();
      this.gradientTexture = undefined;
    }
    if (this.parent) {
      this.parent.remove(this);
    }
  }

  // -----------------------------------------------------------------------
  // Geometry construction
  // -----------------------------------------------------------------------

  private pointsVersion: number = 0;
  private configVersion: number = 0;

  public markDirty(): void {
    this.configVersion++;
  }

  public rebuildGeometry(): void {
    this.pointsVersion++;
    this.buildGeometry();
  }

  public buildGeometry(): void {
    const pts = this.points;
    if (pts.length < 2) {
      this.geometry.setDrawRange(0, 0);
      return;
    }

    const hw = this.strokeWidth / 2;
    const pad = 1.0;
    const hwE = hw + pad;

    const pos = geometryScratch.positions;
    const center = geometryScratch.centers;
    const sa = geometryScratch.sideA;
    const sb = geometryScratch.sideB;
    const tr = geometryScratch.travel;
    const idx = geometryScratch.indices;
    pos.length = 0;
    center.length = 0;
    sa.length = 0;
    sb.length = 0;
    tr.length = 0;
    idx.length = 0;

    const addV: VertFn = (x, y, z, cx, cy, cz, a, b, t) => {
      pos.push(x, y, z);
      center.push(cx, cy, cz);
      sa.push(a);
      sb.push(b);
      tr.push(t);
      return pos.length / 3 - 1;
    };
    const addTri: TriFn = (a, b, c) => {
      idx.push(a, b, c);
    };
    const addQuad = (a: number, b: number, c: number, d: number) => {
      idx.push(a, b, c, a, c, d);
    };

    const n = pts.length - 1;
    const dirs = geometryScratch.directions;
    const norms = geometryScratch.normals;
    const cumLen = geometryScratch.cumulativeLengths;
    cumLen[0] = 0;

    for (let i = 0; i < n; i++) {
      const dx = pts[i + 1]![0] - pts[i]![0];
      const dy = pts[i + 1]![1] - pts[i]![1];
      const dz = pts[i + 1]![2] - pts[i]![2];
      const len = Math.hypot(dx, dy, dz);
      const invL = len > 0.001 ? 1 / len : 0;
      const dir = dirs[i] ?? (dirs[i] = [0, 0, 0]);
      dir[0] = dx * invL;
      dir[1] = dy * invL;
      dir[2] = dz * invL;
      const normal = norms[i] ?? (norms[i] = [0, 0, 0]);
      computeRibbonNormal(normal, dir);
      cumLen[i + 1] = cumLen[i]! + len;
    }

    for (let i = 0; i < n; i++) {
      const p0 = pts[i]!,
        p1 = pts[i + 1]!;
      const nm = norms[i]!;
      const t0 = cumLen[i]!,
        t1 = cumLen[i + 1]!;

      let sPad = hwE,
        ePad = hwE;
      if (i === 0 && this.lineCap === "square") {
        sPad += hw;
      }
      if (i === n - 1 && this.lineCap === "square") {
        ePad += hw;
      }

      const v0 = addV(
        p0[0] + nm[0] * sPad,
        p0[1] + nm[1] * sPad,
        p0[2] + nm[2] * sPad,
        p0[0],
        p0[1],
        p0[2],
        hwE,
        hwE,
        t0,
      );
      const v1 = addV(
        p0[0] - nm[0] * sPad,
        p0[1] - nm[1] * sPad,
        p0[2] - nm[2] * sPad,
        p0[0],
        p0[1],
        p0[2],
        -hwE,
        -hwE,
        t0,
      );
      const v2 = addV(
        p1[0] + nm[0] * ePad,
        p1[1] + nm[1] * ePad,
        p1[2] + nm[2] * ePad,
        p1[0],
        p1[1],
        p1[2],
        hwE,
        hwE,
        t1,
      );
      const v3 = addV(
        p1[0] - nm[0] * ePad,
        p1[1] - nm[1] * ePad,
        p1[2] - nm[2] * ePad,
        p1[0],
        p1[1],
        p1[2],
        -hwE,
        -hwE,
        t1,
      );
      addQuad(v0, v1, v3, v2);

      if (i < n - 1) {
        this.emitJoin(
          addV,
          addTri,
          pts[i + 1]!,
          norms[i]!,
          norms[i + 1]!,
          dirs[i]!,
          dirs[i + 1]!,
          t1,
          hw,
          hwE,
        );
      }
    }

    if (this.lineCap === "round") {
      this.emitRoundCap(addV, addTri, pts[0]!, norms[0]!, -1, cumLen[0], hwE);
      this.emitRoundCap(addV, addTri, pts[n]!, norms[n - 1]!, 1, cumLen[n]!, hwE);
    }

    const attributes = [
      ["a_Position", pos, 3],
      ["a_Center", center, 3],
      ["a_SideA", sa, 1],
      ["a_SideB", sb, 1],
      ["a_Travel", tr, 1],
    ] as const;
    const currentIndex = this.geometry.getIndex();
    const needsUint32Index = pos.length / 3 > 65535;
    const canReuseGeometry =
      currentIndex != undefined &&
      currentIndex.array.length >= idx.length &&
      (currentIndex.array instanceof Uint32Array || !needsUint32Index) &&
      attributes.every(([name, array, itemSize]) => {
        const current = this.geometry.getAttribute(name);
        return current.itemSize === itemSize && current.array.length >= array.length;
      });

    if (!canReuseGeometry) {
      // Replacing BufferAttributes without disposing the old geometry leaves their WebGL buffers
      // registered in Three.js' WeakMap and makes high-frequency line updates leak GPU memory.
      if (currentIndex != undefined || Object.keys(this.geometry.attributes).length > 0) {
        this.geometry.dispose();
      }
      const vertexCapacity = bufferCapacity(pos.length / 3);
      for (const [name, array, itemSize] of attributes) {
        const buffer = new Float32Array(vertexCapacity * itemSize);
        buffer.set(array);
        this.geometry.setAttribute(name, new THREE.BufferAttribute(buffer, itemSize));
      }
      const IndexArray = needsUint32Index ? Uint32Array : Uint16Array;
      const indexBuffer = new IndexArray(bufferCapacity(idx.length));
      indexBuffer.set(idx);
      this.geometry.setIndex(new THREE.BufferAttribute(indexBuffer, 1));
    } else {
      for (const [name, array] of attributes) {
        const current = this.geometry.getAttribute(name) as THREE.BufferAttribute;
        current.copyArray(array);
        current.needsUpdate = true;
      }
      currentIndex.copyArray(idx);
      currentIndex.needsUpdate = true;
    }
    this.geometry.setDrawRange(0, idx.length);
    const totalLen = this.material.uniforms.u_TotalLen;
    if (totalLen) {
      totalLen.value = cumLen[n]!;
    }
    const strokeWidth = this.material.uniforms.u_StrokeWidth;
    if (strokeWidth) {
      strokeWidth.value = this.strokeWidth;
    }
  }

  private emitJoin(
    addV: VertFn,
    addTri: TriFn,
    P: Pt,
    nA: Pt,
    nB: Pt,
    dA: Pt,
    dB: Pt,
    travel: number,
    hw: number,
    hwE: number,
  ): void {
    const cross = dA[0] * dB[1] - dA[1] * dB[0];
    if (Math.abs(cross) < 0.0001) {
      return;
    }

    const sign = cross > 0 ? 1 : -1;
    const outerNA: Pt = [sign * nA[0], sign * nA[1], sign * nA[2]];
    const outerNB: Pt = [sign * nB[0], sign * nB[1], sign * nB[2]];
    const innerNA: Pt = [-outerNA[0], -outerNA[1], -outerNA[2]];
    const innerNB: Pt = [-outerNB[0], -outerNB[1], -outerNB[2]];

    if (this.lineJoin === "round") {
      this.emitRoundJoin(addV, addTri, P, outerNA, outerNB, travel, hw);
      this.emitRoundJoin(addV, addTri, P, innerNA, innerNB, travel, hw);
      return;
    }

    const outerA: Pt = [P[0] + outerNA[0] * hw, P[1] + outerNA[1] * hw, P[2] + outerNA[2] * hw];
    const outerB: Pt = [P[0] + outerNB[0] * hw, P[1] + outerNB[1] * hw, P[2] + outerNB[2] * hw];

    const outerAe: Pt = [P[0] + outerNA[0] * hwE, P[1] + outerNA[1] * hwE, P[2] + outerNA[2] * hwE];
    const outerBe: Pt = [P[0] + outerNB[0] * hwE, P[1] + outerNB[1] * hwE, P[2] + outerNB[2] * hwE];
    const innerAe: Pt = [P[0] + innerNA[0] * hwE, P[1] + innerNA[1] * hwE, P[2] + innerNA[2] * hwE];
    const innerBe: Pt = [P[0] + innerNB[0] * hwE, P[1] + innerNB[1] * hwE, P[2] + innerNB[2] * hwE];

    const miterPt = lineIntersect(outerA, dA, outerB, dB);
    const miterDist = Math.hypot(miterPt[0] - P[0], miterPt[1] - P[1], miterPt[2] - P[2]);
    const useBevel = miterDist > this.strokeMiterlimit * hw;

    if (useBevel || this.lineJoin === "bevel") {
      const bevA = addV(
        outerAe[0],
        outerAe[1],
        outerAe[2],
        P[0],
        P[1],
        P[2],
        sd(outerAe, P, nA),
        sd(outerAe, P, nB),
        travel,
      );
      const bevB = addV(
        outerBe[0],
        outerBe[1],
        outerBe[2],
        P[0],
        P[1],
        P[2],
        sd(outerBe, P, nA),
        sd(outerBe, P, nB),
        travel,
      );
      const inA = addV(
        innerAe[0],
        innerAe[1],
        innerAe[2],
        P[0],
        P[1],
        P[2],
        sd(innerAe, P, nA),
        sd(innerAe, P, nB),
        travel,
      );
      const inB = addV(
        innerBe[0],
        innerBe[1],
        innerBe[2],
        P[0],
        P[1],
        P[2],
        sd(innerBe, P, nA),
        sd(innerBe, P, nB),
        travel,
      );
      const center = addV(P[0], P[1], P[2], P[0], P[1], P[2], 0, 0, travel);

      addTri(inA, bevA, center);
      addTri(bevA, bevB, center);
      addTri(bevB, inB, center);
    } else {
      const miterPtE = lineIntersect(
        [P[0] + outerNA[0] * hwE, P[1] + outerNA[1] * hwE, P[2] + outerNA[2] * hwE],
        dA,
        [P[0] + outerNB[0] * hwE, P[1] + outerNB[1] * hwE, P[2] + outerNB[2] * hwE],
        dB,
      );
      const mV = addV(
        miterPtE[0],
        miterPtE[1],
        miterPtE[2],
        P[0],
        P[1],
        P[2],
        sd(miterPtE, P, nA),
        sd(miterPtE, P, nB),
        travel,
      );
      const inA = addV(
        innerAe[0],
        innerAe[1],
        innerAe[2],
        P[0],
        P[1],
        P[2],
        sd(innerAe, P, nA),
        sd(innerAe, P, nB),
        travel,
      );
      const inB = addV(
        innerBe[0],
        innerBe[1],
        innerBe[2],
        P[0],
        P[1],
        P[2],
        sd(innerBe, P, nA),
        sd(innerBe, P, nB),
        travel,
      );

      addTri(inA, mV, inB);
    }
  }

  private emitRoundJoin(
    addV: VertFn,
    addTri: TriFn,
    P: Pt,
    startN: Pt,
    endN: Pt,
    travel: number,
    hw: number,
  ): void {
    const startAngle = Math.atan2(startN[1], startN[0]);
    const endAngle = Math.atan2(endN[1], endN[0]);

    let sweep = endAngle - startAngle;
    if (sweep > Math.PI) {
      sweep -= 2 * Math.PI;
    }
    if (sweep < -Math.PI) {
      sweep += 2 * Math.PI;
    }

    const segments = Math.max(1, Math.ceil(Math.abs(sweep) / ROUND_SEGMENT_ANGLE));
    const center = addV(P[0], P[1], P[2], P[0], P[1], P[2], 0, 0, travel);
    let prev = addV(
      P[0] + startN[0] * hw,
      P[1] + startN[1] * hw,
      P[2] + startN[2] * hw,
      P[0],
      P[1],
      P[2],
      0,
      0,
      travel,
    );

    for (let i = 1; i <= segments; i++) {
      const t = i / segments;
      const a = startAngle + sweep * t;
      const nx = Math.cos(a),
        ny = Math.sin(a);
      const cur = addV(P[0] + nx * hw, P[1] + ny * hw, P[2], P[0], P[1], P[2], 0, 0, travel);
      addTri(center, prev, cur);
      prev = cur;
    }
  }

  private emitRoundCap(
    addV: VertFn,
    addTri: TriFn,
    P: Pt,
    norm: Pt,
    side: number,
    travel: number,
    hwE: number,
  ): void {
    const startAngle = Math.atan2(norm[1], norm[0]);
    const sweep = Math.PI * side;
    const segments = Math.max(1, Math.ceil(Math.abs(sweep) / ROUND_SEGMENT_ANGLE));

    const center = addV(P[0], P[1], P[2], P[0], P[1], P[2], 0, 0, travel);
    let prev = addV(
      P[0] + norm[0] * hwE,
      P[1] + norm[1] * hwE,
      P[2] + norm[2] * hwE,
      P[0],
      P[1],
      P[2],
      side * hwE,
      side * hwE,
      travel,
    );

    for (let i = 1; i <= segments; i++) {
      const t = i / segments;
      const a = startAngle + sweep * t;
      const nx = Math.cos(a),
        ny = Math.sin(a);
      const isLast = i === segments;
      const sa = isLast ? -side * hwE : 0;
      const sb = isLast ? -side * hwE : 0;
      const cur = addV(P[0] + nx * hwE, P[1] + ny * hwE, P[2], P[0], P[1], P[2], sa, sb, travel);
      addTri(center, prev, cur);
      prev = cur;
    }
  }

  private bakeGradientTexture(stops: GradientStop[]): THREE.DataTexture {
    const size = GRADIENT_TEXTURE_SIZE;
    const data = new Uint8Array(size * 4);
    this.#writeGradientTextureData(data, stops);

    const tex = new THREE.DataTexture(data, size, 1, THREE.RGBAFormat);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  #writeGradientTextureData(data: Uint8Array | Uint8ClampedArray, stops: GradientStop[]): boolean {
    const sorted = [...stops].sort((a, b) => a.offset - b.offset);
    const maxOffset = sorted[sorted.length - 1]!.offset;
    const minOffset = sorted[0]!.offset;
    const range = maxOffset - minOffset;
    const safeRange = range !== 0 ? range : 1;
    let changed = false;

    for (let i = 0; i < GRADIENT_TEXTURE_SIZE; i++) {
      const t = i / (GRADIENT_TEXTURE_SIZE - 1);
      const offset = minOffset + t * safeRange;

      let lo = sorted[0]!,
        hi = sorted[sorted.length - 1]!;
      for (let j = 0; j < sorted.length - 1; j++) {
        if (offset >= sorted[j]!.offset && offset <= sorted[j + 1]!.offset) {
          lo = sorted[j]!;
          hi = sorted[j + 1]!;
          break;
        }
      }

      const segRange = hi.offset - lo.offset;
      const safeSegRange = segRange !== 0 ? segRange : 1;
      const f = Math.max(0, Math.min(1, (offset - lo.offset) / safeSegRange));
      const cLo = parseHexOrRgb(lo.color);
      const cHi = parseHexOrRgb(hi.color);

      const offset4 = i * 4;
      const r = Math.round((cLo[0] + (cHi[0] - cLo[0]) * f) * 255);
      const g = Math.round((cLo[1] + (cHi[1] - cLo[1]) * f) * 255);
      const b = Math.round((cLo[2] + (cHi[2] - cLo[2]) * f) * 255);
      const a = Math.round((cLo[3] + (cHi[3] - cLo[3]) * f) * 255);
      changed ||= data[offset4] !== r;
      changed ||= data[offset4 + 1] !== g;
      changed ||= data[offset4 + 2] !== b;
      changed ||= data[offset4 + 3] !== a;
      data[offset4] = r;
      data[offset4 + 1] = g;
      data[offset4 + 2] = b;
      data[offset4 + 3] = a;
    }
    return changed;
  }
}
