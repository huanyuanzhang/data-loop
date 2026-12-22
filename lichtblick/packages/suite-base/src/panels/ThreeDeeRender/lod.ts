// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { WebGLCapabilities } from "three";

/** DetailLevel 枚举 */
export enum DetailLevel {
  Low,
  Medium,
  High,
}

/** 返回number of samples used for Multi-Sample Anti-Aliasing (MSAA) */
export function msaaSamples(capabilities: WebGLCapabilities): number {
  // 注意： 类型 definition workaround
  return (capabilities as { maxSamples?: number }).maxSamples ?? 0;
}

/** arrow Shaft Subdivisions */
export function arrowShaftSubdivisions(lod: DetailLevel): number {
  switch (lod) {
    case DetailLevel.Low:
      return 12;
    case DetailLevel.Medium:
      return 20;
    case DetailLevel.High:
      return 32;
  }
}

/** arrow Head Subdivisions */
export function arrowHeadSubdivisions(lod: DetailLevel): number {
  switch (lod) {
    case DetailLevel.Low:
      return 12;
    case DetailLevel.Medium:
      return 20;
    case DetailLevel.High:
      return 32;
  }
}

/** cylinder Subdivisions */
export function cylinderSubdivisions(lod: DetailLevel): number {
  switch (lod) {
    case DetailLevel.Low:
      return 12;
    case DetailLevel.Medium:
      return 20;
    case DetailLevel.High:
      return 32;
  }
}

/** sphere Subdivisions */
export function sphereSubdivisions(lod: DetailLevel): number {
  switch (lod) {
    case DetailLevel.Low:
      return 10;
    case DetailLevel.Medium:
      return 24;
    case DetailLevel.High:
      return 32;
  }
}
