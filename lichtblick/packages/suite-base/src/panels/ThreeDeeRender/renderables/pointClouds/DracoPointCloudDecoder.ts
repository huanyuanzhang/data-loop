// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import * as THREE from "three";
import dracoDecoderWasmUrl from "three/examples/jsm/libs/draco/draco_decoder.wasm";
import dracoWasmWrapperJs from "three/examples/jsm/libs/draco/draco_wasm_wrapper.js?raw";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader";

export type DecodedDracoPointCloud = {
  data: Uint8Array;
  pointCount: number;
};

export function interleaveDracoPointAttributes(
  position: THREE.BufferAttribute,
  intensity: THREE.BufferAttribute,
  expectedPointCount: number,
): DecodedDracoPointCloud {
  if (position.itemSize !== 3) {
    throw new Error("Draco point cloud has no float position attribute");
  }
  if (intensity.itemSize !== 1) {
    throw new Error("Draco point cloud has no float intensity attribute");
  }
  if (position.count !== intensity.count || position.count !== expectedPointCount) {
    throw new Error(
      `Draco point count mismatch: expected ${expectedPointCount}, decoded ${position.count}`,
    );
  }
  const output = new Float32Array(position.count * 4);
  for (let index = 0; index < position.count; index++) {
    const offset = index * 4;
    output[offset] = position.getX(index);
    output[offset + 1] = position.getY(index);
    output[offset + 2] = position.getZ(index);
    output[offset + 3] = intensity.getX(index);
  }
  return { data: new Uint8Array(output.buffer), pointCount: position.count };
}

type InternalDracoLoader = DRACOLoader & {
  decodeDracoFile: (
    buffer: ArrayBuffer,
    callback: (geometry: THREE.BufferGeometry) => THREE.BufferGeometry,
    attributeIDs: Record<string, number>,
    attributeTypes: Record<string, string>,
  ) => Promise<THREE.BufferGeometry>;
};

export class DracoPointCloudDecoder {
  readonly #loader: DRACOLoader;

  public constructor() {
    const loader = new DRACOLoader(new THREE.LoadingManager());
    (loader as { _loadLibrary?: (url: string, responseType: string) => unknown })[
      "_loadLibrary"
    ] = async function (url: string, responseType: string) {
      if (url === "draco_wasm_wrapper.js" && responseType === "text") {
        return dracoWasmWrapperJs;
      }
      if (url === "draco_decoder.wasm" && responseType === "arraybuffer") {
        return await (await fetch(dracoDecoderWasmUrl)).arrayBuffer();
      }
      throw new Error(`DRACOLoader attempted to load non-bundled asset: ${url}`);
    };
    loader.setWorkerLimit(1);
    this.#loader = loader;
  }

  public async decode(data: Uint8Array, expectedPointCount: number): Promise<DecodedDracoPointCloud> {
    if (expectedPointCount === 0) {
      return { data: new Uint8Array(), pointCount: 0 };
    }
    const input = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    const geometry = await (this.#loader as InternalDracoLoader).decodeDracoFile(
      input as ArrayBuffer,
      (decoded) => decoded,
      { position: 0, intensity: 1 },
      { position: "Float32Array", intensity: "Float32Array" },
    );
    try {
      const position = geometry.getAttribute("position");
      const intensity = geometry.getAttribute("intensity");
      if (!(position instanceof THREE.BufferAttribute)) {
        throw new Error("Draco point cloud has no float position attribute");
      }
      if (!(intensity instanceof THREE.BufferAttribute)) {
        throw new Error("Draco point cloud has no float intensity attribute");
      }
      return interleaveDracoPointAttributes(position, intensity, expectedPointCount);
    } finally {
      geometry.dispose();
    }
  }

  public dispose(): void {
    this.#loader.dispose();
  }
}
