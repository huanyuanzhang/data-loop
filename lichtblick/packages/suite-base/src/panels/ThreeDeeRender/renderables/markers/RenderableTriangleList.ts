// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as THREE from "three";

import { RenderableMarker } from "./RenderableMarker";
import { markerHasTransparency, makeStandardVertexColorMaterial } from "./materials";
import { DynamicBufferGeometry } from "../../DynamicBufferGeometry";
import type { Renderer } from "../../Renderer";
import { rgbaToLinear } from "../../color";
import { Marker, Vector3 } from "../../ros";

const NOT_DIVISIBLE_ERR = "NOT_DIVISIBLE";
const EMPTY_ERR = "EMPTY";
const COLORS_MISMATCH_ERR = "COLORS_MISMATCH";
const INVALID_POINT_ERR = "INVALID_POINT";

const tempColor = { r: 0, g: 0, b: 0, a: 0 };
const tempPoint = new THREE.Vector3();
const tempEdgeA = new THREE.Vector3();
const tempEdgeB = new THREE.Vector3();
const tempNormal = new THREE.Vector3();
const tempBounds = new THREE.Box3();

/** RenderableTriangleList 组件 */
export class RenderableTriangleList extends RenderableMarker {
  #mesh: THREE.Mesh<DynamicBufferGeometry, THREE.MeshStandardMaterial>;

  public constructor(
    topic: string,
    marker: Marker,
    receiveTime: bigint | undefined,
    renderer: Renderer,
  ) {
    super(topic, marker, receiveTime, renderer);

    this.#mesh = new THREE.Mesh(
      new DynamicBufferGeometry(),
      makeStandardVertexColorMaterial(marker),
    );
    this.#mesh.castShadow = true;
    this.#mesh.receiveShadow = true;
    this.add(this.#mesh);

    this.update(marker, receiveTime);
  }

  public override dispose(): void {
    this.#mesh.material.dispose();
    this.#mesh.geometry.dispose();
  }

  public override update(
    newMarker: Marker,
    receiveTime: bigint | undefined,
    messageTime?: bigint,
  ): void {
    const prevMarker = this.userData.marker;
    super.update(newMarker, receiveTime, messageTime);
    const marker = this.userData.marker;

    let vertexCount = marker.points.length;
    if (vertexCount === 0) {
      this.renderer.settings.errors.addToTopic(
        this.userData.topic,
        EMPTY_ERR,
        `TRIANGLE_LIST: points is empty`,
      );
      this.#mesh.geometry.resize(0);
      return;
    }
    if (vertexCount % 3 !== 0) {
      const markerId = `${marker.ns.length > 0 ? marker.ns + ":" : ""}${marker.id}`;
      this.renderer.settings.errors.addToTopic(
        this.userData.topic,
        NOT_DIVISIBLE_ERR,
        `TRIANGLE_LIST: points.length ${vertexCount} is not divisible by 3 for marker ${markerId}`,
      );
      vertexCount = Math.floor(vertexCount / 3) * 3;
    }
    if (marker.colors.length !== 0 && marker.colors.length !== vertexCount) {
      const markerId = `${marker.ns.length > 0 ? marker.ns + ":" : ""}${marker.id}`;
      this.renderer.settings.errors.addToTopic(
        this.userData.topic,
        COLORS_MISMATCH_ERR,
        `TRIANGLE_LIST: colors.length ${marker.colors.length} != points.length ${vertexCount} for marker ${markerId}`,
      );
      // Non-critical, we'll fall back to default color if needed
    }

    const transparent = markerHasTransparency(marker);
    if (transparent !== markerHasTransparency(prevMarker)) {
      this.#mesh.material.transparent = transparent;
      this.#mesh.material.depthWrite = !transparent;
      this.#mesh.material.needsUpdate = true;
    }

    const geometry = this.#mesh.geometry;
    const previousVertexCount = geometry.drawRange.count;
    geometry.resize(vertexCount);
    if (!geometry.attributes.position) {
      geometry.createAttribute("position", Float32Array, 3);
    }
    if (!geometry.attributes.normal) {
      geometry.createAttribute("normal", Float32Array, 3);
    }
    if (!geometry.attributes.color) {
      geometry.createAttribute("color", Uint8Array, 4, true);
    }

    const vertices = geometry.attributes.position!;
    const normals = geometry.attributes.normal!;
    const colors = geometry.attributes.color!;

    // 更新 position/color buffers with new marker data
    let dataChanged = previousVertexCount !== vertexCount;
    for (let i = 0; i < vertexCount; i++) {
      const point = marker.points[i]!;
      if (!isPointValid(point)) {
        this.renderer.settings.errors.addToTopic(
          this.userData.topic,
          INVALID_POINT_ERR,
          `TRIANGLE_LIST: point at index ${i} is not finite`,
        );
        continue;
      }
      dataChanged =
        dataChanged ||
        vertices.getX(i) !== point.x ||
        vertices.getY(i) !== point.y ||
        vertices.getZ(i) !== point.z;
      vertices.setXYZ(i, point.x, point.y, point.z);

      rgbaToLinear(tempColor, marker.colors[i] ?? marker.color);
      dataChanged =
        dataChanged ||
        colors.getX(i) !== tempColor.r ||
        colors.getY(i) !== tempColor.g ||
        colors.getZ(i) !== tempColor.b ||
        colors.getW(i) !== tempColor.a;
      colors.setXYZW(i, tempColor.r, tempColor.g, tempColor.b, tempColor.a);
    }

    if (dataChanged) {
      // Explicitly tell three.js to send position and color buffers to GPU
      vertices.needsUpdate = true;
      normals.needsUpdate = true;
      colors.needsUpdate = true;
      this.#updateNormalsAndBounds(marker, vertexCount, normals, geometry);
    }
  }

  #updateNormalsAndBounds(
    marker: Marker,
    vertexCount: number,
    normals: THREE.BufferAttribute,
    geometry: DynamicBufferGeometry,
  ): void {
    // DynamicBufferGeometry retains its historical maximum capacity. Three.js' generic
    // computeVertexNormals()/computeBoundingSphere() scan BufferAttribute.count, ignoring the
    // active draw range, so a previously large polygon makes every later update scan stale
    // capacity. TRIANGLE_LIST is non-indexed; compute each face normal and bounds from only the
    // current marker points instead.
    tempBounds.makeEmpty();
    for (let i = 0; i < vertexCount; i++) {
      const point = marker.points[i]!;
      if (isPointValid(point)) {
        tempBounds.expandByPoint(tempPoint.set(point.x, point.y, point.z));
      }
    }

    let faceIndex = 0;
    for (; faceIndex + 2 < vertexCount; faceIndex += 3) {
      const a = marker.points[faceIndex]!;
      const b = marker.points[faceIndex + 1]!;
      const c = marker.points[faceIndex + 2]!;
      if (!isPointValid(a) || !isPointValid(b) || !isPointValid(c)) {
        normals.setXYZ(faceIndex, 0, 0, 0);
        normals.setXYZ(faceIndex + 1, 0, 0, 0);
        normals.setXYZ(faceIndex + 2, 0, 0, 0);
        continue;
      }

      tempEdgeA.set(c.x - b.x, c.y - b.y, c.z - b.z);
      tempEdgeB.set(a.x - b.x, a.y - b.y, a.z - b.z);
      tempNormal.crossVectors(tempEdgeA, tempEdgeB).normalize();
      normals.setXYZ(faceIndex, tempNormal.x, tempNormal.y, tempNormal.z);
      normals.setXYZ(faceIndex + 1, tempNormal.x, tempNormal.y, tempNormal.z);
      normals.setXYZ(faceIndex + 2, tempNormal.x, tempNormal.y, tempNormal.z);
    }
    // Malformed TRIANGLE_LIST messages may contain one or two trailing vertices. They are outside
    // complete primitives, but clear their retained normals so stale capacity cannot leak through.
    for (; faceIndex < vertexCount; faceIndex++) {
      normals.setXYZ(faceIndex, 0, 0, 0);
    }

    const sphere = (geometry.boundingSphere ??= new THREE.Sphere());
    if (tempBounds.isEmpty()) {
      sphere.center.set(0, 0, 0);
      sphere.radius = 0;
      return;
    }

    tempBounds.getCenter(sphere.center);
    let maxRadiusSq = 0;
    for (let i = 0; i < vertexCount; i++) {
      const point = marker.points[i]!;
      if (isPointValid(point)) {
        maxRadiusSq = Math.max(
          maxRadiusSq,
          sphere.center.distanceToSquared(tempPoint.set(point.x, point.y, point.z)),
        );
      }
    }
    sphere.radius = Math.sqrt(maxRadiusSq);
  }
}

function isPointValid(pt: Vector3): boolean {
  return Number.isFinite(pt.x) && Number.isFinite(pt.y) && Number.isFinite(pt.z);
}
