// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as THREE from "three";

import { EDGE_LINE_SEGMENTS_NAME } from "@lichtblick/suite-base/panels/ThreeDeeRender/ModelCache";

import { RenderableMarker } from "./RenderableMarker";
import { makeStandardMaterial } from "./materials";
import type { IRenderer } from "../../IRenderer";
import { rgbToThreeColor } from "../../color";
import { disposeMeshesRecursive } from "../../dispose";
import { Marker } from "../../ros";
import { removeLights, replaceMaterials } from "../models";

const MESH_FETCH_FAILED = "MESH_FETCH_FAILED";
const BILLBOARD_SUFFIX = "#billboard";
const CACHED_IMAGE_RESOURCE_URL = "__lichtblickCachedImageResourceUrl";
const MAX_CACHED_IMAGE_TEXTURES = 64;
const DEFERRED_MESH_DISPOSE_MS = 1_000;
const tempMeshWorldPosition = new THREE.Vector3();

type CachedImageTexture = {
  promise: Promise<THREE.Texture>;
  texture?: THREE.Texture;
  referenceCount: number;
  lastUsed: number;
};

type DeferredDisposal = {
  disposeAt: number;
  object: THREE.Object3D;
};

type DeferredDisposalQueue = {
  disposals: DeferredDisposal[];
  handleEndFrame: () => void;
};

const cachedImageTextures = new Map<string, CachedImageTexture>();
const deferredDisposalQueues = new WeakMap<IRenderer, DeferredDisposalQueue>();
let cachedImageUseCounter = 0;

async function acquireImageTexture(url: string): Promise<THREE.Texture> {
  let entry = cachedImageTextures.get(url);
  if (!entry) {
    entry = {
      promise: new THREE.TextureLoader().loadAsync(url).then((texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;
        entry!.texture = texture;
        return texture;
      }),
      referenceCount: 0,
      lastUsed: ++cachedImageUseCounter,
    };
    cachedImageTextures.set(url, entry);
  }

  entry.referenceCount++;
  entry.lastUsed = ++cachedImageUseCounter;
  try {
    return await entry.promise;
  } catch (error) {
    entry.referenceCount--;
    if (cachedImageTextures.get(url) === entry) {
      cachedImageTextures.delete(url);
    }
    throw error;
  }
}

function pruneImageTextureCache(): void {
  if (cachedImageTextures.size <= MAX_CACHED_IMAGE_TEXTURES) {
    return;
  }

  const unusedEntries = [...cachedImageTextures.entries()]
    .filter(([, entry]) => entry.referenceCount === 0)
    .sort(([, first], [, second]) => first.lastUsed - second.lastUsed);
  for (const [url, entry] of unusedEntries) {
    if (cachedImageTextures.size <= MAX_CACHED_IMAGE_TEXTURES) {
      break;
    }
    cachedImageTextures.delete(url);
    entry.texture?.dispose();
  }
}

function releaseImageTexture(url: string): void {
  const entry = cachedImageTextures.get(url);
  if (!entry) {
    return;
  }
  entry.referenceCount = Math.max(0, entry.referenceCount - 1);
  entry.lastUsed = ++cachedImageUseCounter;
  pruneImageTextureCache();
}

function disposeLoadedObject(object: THREE.Object3D): void {
  const cachedImageUrl = object.userData[CACHED_IMAGE_RESOURCE_URL] as string | undefined;
  if (cachedImageUrl != undefined) {
    // Image textures are shared by short-lived marker meshes. Detach the shared map before the
    // normal material cleanup so one marker cannot dispose a texture still used by another.
    object.traverse((child) => {
      if (!(child instanceof THREE.Mesh || child instanceof THREE.Sprite)) {
        return;
      }
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) {
        if (
          (material instanceof THREE.MeshBasicMaterial ||
            material instanceof THREE.SpriteMaterial) &&
          material.map
        ) {
          // THREE.Material map slots use null to represent an intentionally detached texture.
          // eslint-disable-next-line no-restricted-syntax
          material.map = null;
        }
      }
    });
  }

  disposeMeshesRecursive(object);
  if (cachedImageUrl != undefined) {
    releaseImageTexture(cachedImageUrl);
  }
}

function deferLoadedObjectDisposal(renderer: IRenderer, object: THREE.Object3D): void {
  let queue = deferredDisposalQueues.get(renderer);
  if (!queue) {
    queue = {
      disposals: [],
      handleEndFrame: () => {
        const currentQueue = deferredDisposalQueues.get(renderer);
        if (!currentQueue) {
          return;
        }

        const now = performance.now();
        const remaining: DeferredDisposal[] = [];
        for (const disposal of currentQueue.disposals) {
          if (disposal.disposeAt <= now) {
            disposeLoadedObject(disposal.object);
          } else {
            remaining.push(disposal);
          }
        }
        currentQueue.disposals = remaining;

        if (remaining.length === 0) {
          renderer.off("endFrame", currentQueue.handleEndFrame);
          deferredDisposalQueues.delete(renderer);
        } else {
          renderer.queueAnimationFrame();
        }
      },
    };
    deferredDisposalQueues.set(renderer, queue);
    renderer.on("endFrame", queue.handleEndFrame);
  }

  queue.disposals.push({
    disposeAt: performance.now() + DEFERRED_MESH_DISPOSE_MS,
    object,
  });
  renderer.queueAnimationFrame();
}

/** RenderableMeshResource 组件 */
export class RenderableMeshResource extends RenderableMarker {
  #mesh: THREE.Object3D | undefined;
  #material: THREE.MeshStandardMaterial;
  #referenceUrl: string | undefined;

  /** Track updates to avoid race conditions when asynchronously loading models */
  #updateId = 0;

  public constructor(
    topic: string,
    marker: Marker,
    receiveTime: bigint | undefined,
    renderer: IRenderer,
    options?: { referenceUrl?: string },
  ) {
    super(topic, marker, receiveTime, renderer);

    this.#material = makeStandardMaterial(marker.color);
    this.#referenceUrl = options?.referenceUrl;
    this.update(marker, receiveTime, undefined, true);
  }

  public override dispose(): void {
    // Invalidate an in-flight asynchronous load before releasing the current mesh/material.
    this.#updateId++;
    if (this.#mesh) {
      deferLoadedObjectDisposal(this.renderer, this.#mesh);
      this.#mesh = undefined;
    }
    this.#material.dispose();
  }

  public override update(
    newMarker: Marker,
    receiveTime: bigint | undefined,
    messageTime?: bigint,
    // eslint-disable-next-line @lichtblick/no-boolean-parameters
    forceLoad?: boolean,
  ): void {
    const prevMarker = this.userData.marker;
    super.update(newMarker, receiveTime, messageTime);
    const marker = this.userData.marker;

    const transparent = marker.color.a < 1;
    if (transparent !== this.#material.transparent) {
      this.#material.transparent = transparent;
      this.#material.depthWrite = !transparent;
      this.#material.needsUpdate = true;
    }

    rgbToThreeColor(this.#material.color, marker.color);
    this.#material.opacity = marker.color.a;

    if (forceLoad === true || marker.mesh_resource !== prevMarker.mesh_resource) {
      const curUpdateId = ++this.#updateId;

      const opts = { useEmbeddedMaterials: marker.mesh_use_embedded_materials };
      const errors = this.renderer.settings.errors;
      if (this.#mesh) {
        // MarkerPool can reuse this renderable for a different resource after DELETEALL. Do not
        // show the stale mesh at the new marker pose while its replacement is loading (for
        // example, a 256x64 fence plane briefly appearing where a 64x64 billboard icon belongs).
        // Keep the hidden mesh allocated until the replacement's first frame so its material can
        // still hold the shared Three.js shader program alive.
        this.#mesh.visible = false;
      }
      this.#loadModel(marker.mesh_resource, marker.color, opts)
        .then((mesh) => {
          if (!mesh) {
            return;
          }
          if (this.#updateId !== curUpdateId) {
            // another update has started
            disposeLoadedObject(mesh);
            return;
          }

          const previousMesh = this.#mesh;
          this.#mesh = mesh;
          this.add(mesh);
          if (previousMesh) {
            this.remove(previousMesh);

            // Marker topics can delete and recreate the same image marker between adjacent frames.
            // Keep recently rendered materials alive briefly so Three.js' shared program reference
            // count does not repeatedly fall to zero and trigger another shader link.
            deferLoadedObjectDisposal(this.renderer, previousMesh);
          }
          this.#updateOutlineVisibility();

          // 移除 any mesh fetch error message since loading was successful
          this.renderer.settings.errors.remove(this.userData.settingsPath, MESH_FETCH_FAILED);
          // 渲染 new frame now that model is loaded
          this.renderer.queueAnimationFrame();
        })
        .catch((err: unknown) => {
          errors.add(
            this.userData.settingsPath,
            MESH_FETCH_FAILED,
            `Unhandled error loading mesh from "${marker.mesh_resource}": ${(err as Error).message}`,
          );
        });
    }
    this.#updateOutlineVisibility();

    if (this.#isBillboardResource(marker.mesh_resource)) {
      // Billboard image size is recomputed once per frame from marker.scale in CSS pixels.
      this.scale.set(1, 1, 1);
    } else {
      this.scale.set(marker.scale.x, marker.scale.y, marker.scale.z);
    }
  }

  public startFrame(_currentTime: bigint, _renderFrameId: string, _fixedFrameId: string): void {
    const marker = this.userData.marker;
    if (!this.#isBillboardResource(marker.mesh_resource)) {
      return;
    }

    const camera = this.renderer.cameraHandler.getActiveCamera();
    const canvasWidth = Math.max(1, this.renderer.input.canvasSize.x);
    const canvasHeight = Math.max(1, this.renderer.input.canvasSize.y);
    const pixelWidth = Math.max(0.001, marker.scale.x);
    const pixelHeight = Math.max(0.001, marker.scale.y);

    this.getWorldPosition(tempMeshWorldPosition);
    tempMeshWorldPosition.applyMatrix4(camera.matrixWorldInverse);

    let worldWidth = 0;
    let worldHeight = 0;
    if (camera instanceof THREE.PerspectiveCamera) {
      const depth = Math.max(0.001, -tempMeshWorldPosition.z);
      const visibleHeight =
        (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / camera.zoom;
      const visibleWidth = visibleHeight * camera.aspect;
      worldWidth = (visibleWidth / canvasWidth) * pixelWidth;
      worldHeight = (visibleHeight / canvasHeight) * pixelHeight;
    } else if (camera instanceof THREE.OrthographicCamera) {
      const visibleWidth = (camera.right - camera.left) / camera.zoom;
      const visibleHeight = (camera.top - camera.bottom) / camera.zoom;
      worldWidth = (visibleWidth / canvasWidth) * pixelWidth;
      worldHeight = (visibleHeight / canvasHeight) * pixelHeight;
    }

    if (worldWidth > 0 && worldHeight > 0) {
      this.scale.set(worldWidth, worldHeight, 1);
    }
  }

  #updateOutlineVisibility(): void {
    const showOutlines = this.showGeneratedOutlines;
    this.traverse((lineSegments) => {
      // Want to avoid picking up LineSegments from model itself
      // only update line segments that we've added with special name
      if (
        lineSegments instanceof THREE.LineSegments &&
        lineSegments.name === EDGE_LINE_SEGMENTS_NAME
      ) {
        lineSegments.visible = showOutlines;
      }
    });
  }

  #isImageResource(url: string): boolean {
    const normalizedUrl = this.#normalizeResourceUrl(url);
    return (
      normalizedUrl.startsWith("data:image/") ||
      /\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i.test(normalizedUrl)
    );
  }

  #isBillboardResource(url: string): boolean {
    return url.endsWith(BILLBOARD_SUFFIX);
  }

  #normalizeResourceUrl(url: string): string {
    return this.#isBillboardResource(url) ? url.slice(0, -BILLBOARD_SUFFIX.length) : url;
  }

  async #loadImagePlane(url: string, color: Marker["color"]): Promise<THREE.Object3D> {
    const billboard = this.#isBillboardResource(url);
    const normalizedUrl = this.#normalizeResourceUrl(url);
    const texture = await acquireImageTexture(normalizedUrl);

    if (billboard) {
      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        opacity: color.a,
        color: 0xffffff,
      });
      rgbToThreeColor(material.color, color);

      const sprite = new THREE.Sprite(material);
      sprite.userData[CACHED_IMAGE_RESOURCE_URL] = normalizedUrl;
      sprite.renderOrder = 2000;
      sprite.castShadow = false;
      sprite.receiveShadow = false;
      return sprite;
    }

    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.rotateZ(Math.PI / 2);
    geometry.rotateY(Math.PI / 2);

    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      opacity: color.a,
      color: 0xffffff,
    });
    rgbToThreeColor(material.color, color);

    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData[CACHED_IMAGE_RESOURCE_URL] = normalizedUrl;
    mesh.renderOrder = 2000;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  }

  async #loadModel(
    url: string,
    color: Marker["color"],
    opts: { useEmbeddedMaterials: boolean },
  ): Promise<THREE.Object3D | undefined> {
    if (this.#isImageResource(url)) {
      return await this.#loadImagePlane(url, color);
    }

    const cachedModel = await this.renderer.modelCache.load(
      url,
      { referenceUrl: this.#referenceUrl },
      (err) => {
        this.renderer.settings.errors.add(
          this.userData.settingsPath,
          MESH_FETCH_FAILED,
          `Error loading mesh from "${url}": ${err.message}`,
        );
      },
    );

    if (!cachedModel) {
      if (!this.renderer.settings.errors.hasError(this.userData.settingsPath, MESH_FETCH_FAILED)) {
        this.renderer.settings.errors.add(
          this.userData.settingsPath,
          MESH_FETCH_FAILED,
          `Failed to load mesh from "${url}"`,
        );
      }
      return undefined;
    }

    const mesh = cachedModel.clone(true);
    removeLights(mesh);
    if (!opts.useEmbeddedMaterials) {
      replaceMaterials(mesh, this.#material);
    }

    return mesh;
  }
}
