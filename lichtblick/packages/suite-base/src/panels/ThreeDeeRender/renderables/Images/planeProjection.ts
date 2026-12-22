// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as THREE from "three";

import { ICameraModel } from "@lichtblick/suite";

import { Pose } from "../../transforms";

const SEGMENTS = 100;
const GRID_WIDTH = SEGMENTS + 1;
const DEFAULT_MIN_ANGLE_SINE = Math.sin(Math.PI / 180);

export type CameraRayGrid = {
  rays: Float64Array;
  uvs: Float32Array;
};

/** Cache calibrated unit rays independently of the image texture and relative TF. */
export function createCameraRayGrid(cameraModel: ICameraModel): CameraRayGrid {
  const rays = new Float64Array(GRID_WIDTH * GRID_WIDTH * 3);
  const uvs = new Float32Array(GRID_WIDTH * GRID_WIDTH * 2);
  const pixel = { x: 0, y: 0 };
  const ray = new THREE.Vector3();
  for (let y = 0; y < GRID_WIDTH; y++) {
    for (let x = 0; x < GRID_WIDTH; x++) {
      const index = y * GRID_WIDTH + x;
      pixel.x = (x / SEGMENTS) * cameraModel.width;
      pixel.y = (y / SEGMENTS) * cameraModel.height;
      cameraModel.projectPixelTo3dRay(ray, pixel);
      ray.normalize();
      ray.toArray(rays, index * 3);
      uvs[index * 2] = x / SEGMENTS;
      uvs[index * 2 + 1] = y / SEGMENTS;
    }
  }
  return { rays, uvs };
}

/** Intersect camera rays with Z=height in the projection frame; output stays camera-local. */
export function createPlaneProjectionGeometry(
  grid: CameraRayGrid,
  cameraPose: Readonly<Pose>,
  height: number,
  maxDistance: number | undefined,
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const count = GRID_WIDTH * GRID_WIDTH;
  const positions = new Float32Array(count * 3);
  const valid = new Uint8Array(count);
  const indices: number[] = [];
  const q = cameraPose.orientation;
  const rotation = new THREE.Quaternion(q.x, q.y, q.z, q.w).normalize();
  const ray = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const deltaZ = height - cameraPose.position.z;
  const minAngleSine = maxDistance == undefined ? DEFAULT_MIN_ANGLE_SINE : 1e-6;
  for (let index = 0; index < count; index++) {
    ray.fromArray(grid.rays, index * 3);
    direction.copy(ray).applyQuaternion(rotation);
    if (!Number.isFinite(direction.z) || Math.abs(direction.z) < minAngleSine) {
      continue;
    }
    const distance = deltaZ / direction.z;
    if (
      !Number.isFinite(distance) ||
      distance <= 0 ||
      (maxDistance != undefined && distance > maxDistance) ||
      ![ray.x, ray.y, ray.z].every(Number.isFinite)
    ) {
      continue;
    }
    ray.multiplyScalar(distance).toArray(positions, index * 3);
    valid[index] = 1;
  }

  // Never connect a valid ground point to an invalid/horizon/behind-camera vertex.
  for (let y = 0; y < SEGMENTS; y++) {
    for (let x = 0; x < SEGMENTS; x++) {
      const a = y * GRID_WIDTH + x;
      const b = a + GRID_WIDTH;
      const c = b + 1;
      const d = a + 1;
      if (valid[a] === 1 && valid[b] === 1 && valid[d] === 1) {
        indices.push(a, b, d);
      }
      if (valid[b] === 1 && valid[c] === 1 && valid[d] === 1) {
        indices.push(b, c, d);
      }
    }
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(grid.uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}
