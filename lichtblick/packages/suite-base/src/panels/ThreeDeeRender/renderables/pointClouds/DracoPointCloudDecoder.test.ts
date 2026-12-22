// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import * as THREE from "three";

import { interleaveDracoPointAttributes } from "./DracoPointCloudDecoder";

describe("interleaveDracoPointAttributes", () => {
  it("converts Draco position and intensity attributes to x/y/z/intensity float32 rows", () => {
    const position = new THREE.Float32BufferAttribute([1, 2, 3, 4, 5, 6], 3);
    const intensity = new THREE.Float32BufferAttribute([10, 20], 1);
    const decoded = interleaveDracoPointAttributes(position, intensity, 2);
    expect(decoded.pointCount).toBe(2);
    expect(Array.from(new Float32Array(decoded.data.buffer))).toEqual([1, 2, 3, 10, 4, 5, 6, 20]);
  });

  it("rejects a point-count mismatch", () => {
    const position = new THREE.Float32BufferAttribute([1, 2, 3], 3);
    const intensity = new THREE.Float32BufferAttribute([10], 1);
    expect(() => interleaveDracoPointAttributes(position, intensity, 2)).toThrow(
      "Draco point count mismatch",
    );
  });
});
