// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as THREE from "three";

/** dispose Material */
export function disposeMaterial(material: THREE.Material): void {
  const anyMaterial = material as THREE.Material & {
    map?: THREE.Texture | null;
    lightMap?: THREE.Texture | null;
    aoMap?: THREE.Texture | null;
    emissiveMap?: THREE.Texture | null;
    bumpMap?: THREE.Texture | null;
    normalMap?: THREE.Texture | null;
    displacementMap?: THREE.Texture | null;
    roughnessMap?: THREE.Texture | null;
    metalnessMap?: THREE.Texture | null;
    alphaMap?: THREE.Texture | null;
    envMap?: THREE.Texture | null;
    specularMap?: THREE.Texture | null;
  };
  anyMaterial.map?.dispose();
  anyMaterial.lightMap?.dispose();
  anyMaterial.aoMap?.dispose();
  anyMaterial.emissiveMap?.dispose();
  anyMaterial.bumpMap?.dispose();
  anyMaterial.normalMap?.dispose();
  anyMaterial.displacementMap?.dispose();
  anyMaterial.roughnessMap?.dispose();
  anyMaterial.metalnessMap?.dispose();
  anyMaterial.alphaMap?.dispose();
  anyMaterial.envMap?.dispose();
  anyMaterial.specularMap?.dispose();
  material.dispose();
}

/** dispose Meshes Recursive */
export function disposeMeshesRecursive(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Sprite) {
      child.geometry.dispose();
      if (Array.isArray(child.material)) {
        for (const material of child.material) {
          if (material instanceof THREE.Material) {
            disposeMaterial(material);
          }
        }
      } else if (child.material instanceof THREE.Material) {
        disposeMaterial(child.material);
      }
    }
  });
}
