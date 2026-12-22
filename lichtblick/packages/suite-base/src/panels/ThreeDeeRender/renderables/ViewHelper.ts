// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls";

import type { IRenderer } from "../IRenderer";

const vpTemp = new THREE.Vector4();

const viewPosition = {
  posX: "posX",
  posY: "posY",
  posZ: "posZ",
  negX: "negX",
  negY: "negY",
  negZ: "negZ",
} as const;
export type ViewType = keyof typeof viewPosition;

/**
 * 视角辅助组件 (ViewHelper)
 *
 * 参考 xtreme1 的 ViewHelper 实现，在 3D 视图右下角渲染一个可点击的坐标轴 gizmo，
 * 用户点击 X/Y/Z 轴小球可快速切换到对应视角。
 *
 * 关键设计：
 * - 使用独立的 OrthographicCamera 在主画布的子视口渲染
 * - 动画使用 rotateTowards 步进式插值
 * - 动画期间不调用 controls.update()，仅在结束时同步一次
 * - 点击前同步 quaternion 到主相机，确保 raycaster 正确
 */
export class ViewHelper extends THREE.Object3D {
  public controls: OrbitControls;
  public renderer: IRenderer;
  public isViewHelper = true;
  public camera: THREE.OrthographicCamera;
  #raycaster = new THREE.Raycaster();
  #mouse = new THREE.Vector2();
  #dummy: THREE.Object3D;
  #clock: THREE.Clock;

  #posXAxisHelper: THREE.Sprite;
  #posYAxisHelper: THREE.Sprite;
  #posZAxisHelper: THREE.Sprite;
  #negXAxisHelper: THREE.Sprite;
  #negYAxisHelper: THREE.Sprite;
  #negZAxisHelper: THREE.Sprite;
  #point = new THREE.Vector3();
  #dim = 128;
  #turnRate = 2 * Math.PI; // 弧度/秒
  #radius = 0;
  #targetPosition = new THREE.Vector3();
  #targetQuaternion = new THREE.Quaternion();
  #q1 = new THREE.Quaternion();
  #q2 = new THREE.Quaternion();
  #m = new THREE.Matrix4();
  #offset = new THREE.Vector3();
  #quat = new THREE.Quaternion();
  #quatInverse = new THREE.Quaternion();
  #spherical = new THREE.Spherical();
  #interactiveObjects: THREE.Sprite[];
  #rafId: number | undefined;

  #geometries: THREE.BufferGeometry[] = [];
  #materials: THREE.Material[] = [];
  #textures: THREE.Texture[] = [];

  public constructor(renderer: IRenderer, controls: OrbitControls) {
    super();
    this.controls = controls;
    this.renderer = renderer;

    const color1 = new THREE.Color("#ff3653");
    const color2 = new THREE.Color("#8adb00");
    const color3 = new THREE.Color("#2c8fff");

    const interactiveObjects: THREE.Sprite[] = [];
    this.#dummy = new THREE.Object3D();
    // 使用与主相机相同的 up 向量，保证与 OrbitControls 一致
    this.#dummy.up.copy(controls.object.up);

    this.camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0, 4);
    this.camera.position.set(0, 0, 2);
    this.#clock = new THREE.Clock();

    this.#m = new THREE.Matrix4();

    const geometry = new THREE.BoxGeometry(0.8, 0.05, 0.05).translate(0.4, 0, 0);
    this.#geometries.push(geometry);

    const xAxis = new THREE.Mesh(geometry, getAxisMaterial(color1));
    const yAxis = new THREE.Mesh(geometry, getAxisMaterial(color2));
    const zAxis = new THREE.Mesh(geometry, getAxisMaterial(color3));

    yAxis.rotation.z = Math.PI / 2;
    zAxis.rotation.y = -Math.PI / 2;

    this.add(xAxis);
    this.add(zAxis);
    this.add(yAxis);

    const posXAxisHelper = new THREE.Sprite(getSpriteMaterial(color1, "X"));
    posXAxisHelper.userData.type = viewPosition.posX;
    const posYAxisHelper = new THREE.Sprite(getSpriteMaterial(color2, "Y"));
    posYAxisHelper.userData.type = viewPosition.posY;
    const posZAxisHelper = new THREE.Sprite(getSpriteMaterial(color3, "Z"));
    posZAxisHelper.userData.type = viewPosition.posZ;
    const negXAxisHelper = new THREE.Sprite(getSpriteMaterial(color1));
    negXAxisHelper.userData.type = viewPosition.negX;
    const negYAxisHelper = new THREE.Sprite(getSpriteMaterial(color2));
    negYAxisHelper.userData.type = viewPosition.negY;
    const negZAxisHelper = new THREE.Sprite(getSpriteMaterial(color3));
    negZAxisHelper.userData.type = viewPosition.negZ;

    posXAxisHelper.position.x = 1;
    posYAxisHelper.position.y = 1;
    posZAxisHelper.position.z = 1;
    negXAxisHelper.position.x = -1;
    negXAxisHelper.scale.setScalar(0.8);
    negYAxisHelper.position.y = -1;
    negYAxisHelper.scale.setScalar(0.8);
    negZAxisHelper.position.z = -1;
    negZAxisHelper.scale.setScalar(0.8);

    this.add(posXAxisHelper);
    this.add(posYAxisHelper);
    this.add(posZAxisHelper);
    this.add(negXAxisHelper);
    this.add(negYAxisHelper);
    this.add(negZAxisHelper);
    this.#posXAxisHelper = posXAxisHelper;
    this.#posYAxisHelper = posYAxisHelper;
    this.#posZAxisHelper = posZAxisHelper;
    this.#negXAxisHelper = negXAxisHelper;
    this.#negYAxisHelper = negYAxisHelper;
    this.#negZAxisHelper = negZAxisHelper;

    interactiveObjects.push(posXAxisHelper);
    interactiveObjects.push(posYAxisHelper);
    interactiveObjects.push(posZAxisHelper);
    interactiveObjects.push(negXAxisHelper);
    interactiveObjects.push(negYAxisHelper);
    interactiveObjects.push(negZAxisHelper);
    this.#interactiveObjects = interactiveObjects;

    // 用于将相机 up 向量转换到 Y-up 空间的四元数
    this.#quat = new THREE.Quaternion().setFromUnitVectors(
      controls.object.up,
      new THREE.Vector3(0, 1, 0),
    );
    this.#quatInverse = this.#quat.clone().invert();

    function getAxisMaterial(color: THREE.Color): THREE.MeshBasicMaterial {
      const mat = new THREE.MeshBasicMaterial({ color, toneMapped: false });
      return mat;
    }

    function getSpriteMaterial(
      color: THREE.Color,
      text: string | null = null,
    ): THREE.SpriteMaterial {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;

      const context = canvas.getContext("2d") as CanvasRenderingContext2D;
      context.beginPath();
      context.arc(32, 32, 16, 0, 2 * Math.PI);
      context.closePath();
      context.fillStyle = color.getStyle();
      context.fill();

      if (text !== null) {
        context.font = "24px Arial";
        context.textAlign = "center";
        context.fillStyle = "#000000";
        context.fillText(text, 32, 41);
      }

      const texture = new THREE.CanvasTexture(canvas);
      const mat = new THREE.SpriteMaterial({
        map: texture,
        depthTest: false,
        toneMapped: true,
      });
      return mat;
    }

    // 收集所有需要 dispose 的材质和纹理
    this.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const mat = obj.material;
        if (Array.isArray(mat)) {
          this.#materials.push(...mat);
        } else if (mat) {
          this.#materials.push(mat);
        }
      } else if (obj instanceof THREE.Sprite) {
        const mat = obj.material as THREE.SpriteMaterial;
        if (mat) {
          this.#materials.push(mat);
          if (mat.map) {
            this.#textures.push(mat.map);
          }
        }
      }
    });
  }

  /** 在主画布右下角子视口渲染 ViewHelper */
  public render(gl: THREE.WebGLRenderer): void {
    const mainCamera = this.controls.object;
    // 同步 ViewHelper 的 quaternion 为主相机 quaternion 的逆，使 gizmo 始终面向相机
    this.quaternion.copy(mainCamera.quaternion).invert();
    this.updateMatrixWorld();

    // 根据主相机朝向调整正负轴 sprite 的透明度
    this.#point.set(0, 0, 1);
    this.#point.applyQuaternion(mainCamera.quaternion);

    if (this.#point.x >= 0) {
      this.#posXAxisHelper.material.opacity = 1;
      this.#negXAxisHelper.material.opacity = 0.5;
    } else {
      this.#posXAxisHelper.material.opacity = 0.5;
      this.#negXAxisHelper.material.opacity = 1;
    }

    if (this.#point.y >= 0) {
      this.#posYAxisHelper.material.opacity = 1;
      this.#negYAxisHelper.material.opacity = 0.5;
    } else {
      this.#posYAxisHelper.material.opacity = 0.5;
      this.#negYAxisHelper.material.opacity = 1;
    }

    if (this.#point.z >= 0) {
      this.#posZAxisHelper.material.opacity = 1;
      this.#negZAxisHelper.material.opacity = 0.5;
    } else {
      this.#posZAxisHelper.material.opacity = 0.5;
      this.#negZAxisHelper.material.opacity = 1;
    }

    // WebGLRenderer#setViewport receives CSS pixels and applies its own pixel ratio.
    const canvasWidth = this.renderer.input.canvasSize.width;
    const x = canvasWidth - this.#dim;

    gl.clearDepth();

    gl.getViewport(vpTemp);
    gl.setViewport(x, 0, this.#dim, this.#dim);

    gl.render(this, this.camera);

    gl.setViewport(vpTemp.x, vpTemp.y, vpTemp.z, vpTemp.w);
  }

  /** 处理点击事件，offsetX/offsetY 相对于 128x128 overlay div */
  public handleClick(event: MouseEvent): boolean {
    const dim = this.#dim;
    this.#mouse.x = (event.offsetX / dim) * 2 - 1;
    this.#mouse.y = (-event.offsetY / dim) * 2 + 1;

    // 点击前同步 quaternion，确保 sprite 世界矩阵正确
    const mainCamera = this.controls.object;
    this.quaternion.copy(mainCamera.quaternion).invert();
    this.updateMatrixWorld();

    // 同步 raycaster 相机的位置和朝向到 ViewHelper 的坐标系
    this.camera.position.set(0, 0, 2);
    this.camera.quaternion.set(0, 0, 0, 1);
    this.camera.updateMatrixWorld();

    this.#raycaster.setFromCamera(this.#mouse, this.camera);

    const intersects = this.#raycaster.intersectObjects(this.#interactiveObjects);
    const intersection = intersects[0];
    if (intersection) {
      const object = intersection.object;
      this.view(object.userData.type as ViewType);
      return true;
    }
    return false;
  }

  /** 切换到指定视角 */
  public view(type: ViewType): void {
    // 取消正在进行的动画
    if (this.#rafId !== undefined) {
      cancelAnimationFrame(this.#rafId);
      this.#rafId = undefined;
    }

    const focusPoint = this.controls.target;
    const camera = this.controls.object;

    switch (type) {
      case viewPosition.posX:
        this.#targetPosition.set(1, 0, 0);
        break;
      case viewPosition.posY:
        this.#targetPosition.set(0, 1, 0);
        break;
      case viewPosition.posZ:
        this.#targetPosition.set(0, 0, 1);
        break;
      case viewPosition.negX:
        this.#targetPosition.set(-1, 0, 0);
        break;
      case viewPosition.negY:
        this.#targetPosition.set(0, -1, 0);
        break;
      case viewPosition.negZ:
        this.#targetPosition.set(0, 0, -1);
        break;
      default:
        console.error("ViewHelper: Invalid axis.");
        return;
    }

    this.#offset.copy(this.#targetPosition);
    this.#offset.applyQuaternion(this.#quat);
    this.#spherical.setFromVector3(this.#offset);
    this.#spherical.phi = Math.max(
      this.controls.minPolarAngle,
      Math.min(this.controls.maxPolarAngle, this.#spherical.phi),
    );
    this.#spherical.makeSafe();
    this.#offset.setFromSpherical(this.#spherical);
    this.#offset.applyQuaternion(this.#quatInverse);
    this.#targetPosition.set(0, 0, 0).add(this.#offset);
    this.#m.lookAt(this.#targetPosition, new THREE.Vector3(0, 0, 0), camera.up);
    this.#targetQuaternion.setFromRotationMatrix(this.#m);
    this.#radius = camera.position.distanceTo(focusPoint);
    this.#targetPosition.multiplyScalar(this.#radius).add(focusPoint);

    this.#dummy.position.copy(focusPoint);
    this.#dummy.lookAt(camera.position);
    this.#q1.copy(this.#dummy.quaternion);
    this.#dummy.lookAt(this.#targetPosition);
    this.#q2.copy(this.#dummy.quaternion);

    this.#clock = new THREE.Clock();
    this.#animate();
  }

  #animate = (): void => {
    const delta = this.#clock.getDelta();
    const step = delta * this.#turnRate;
    const focusPoint = this.controls.target;
    const camera = this.controls.object;

    // 通过 slerp 插值相机位置（在单位球面上）
    this.#q1.rotateTowards(this.#q2, step);
    camera.position
      .set(0, 0, 1)
      .applyQuaternion(this.#q1)
      .multiplyScalar(this.#radius)
      .add(focusPoint);
    // 插值相机朝向
    camera.quaternion.rotateTowards(this.#targetQuaternion, step);

    // 触发主场景重绘（会同时通过 endFrame 事件渲染 ViewHelper）
    this.renderer.queueAnimationFrame();

    if (this.#q1.angleTo(this.#q2) < 1e-6) {
      // 动画结束：同步 OrbitControls 内部状态
      this.#rafId = undefined;
      // controls.update() 会从 camera.position 重新推导 spherical，并触发 cameraMove 事件
      this.controls.update();
    } else {
      this.#rafId = requestAnimationFrame(this.#animate);
    }
  };

  public dispose(): void {
    if (this.#rafId !== undefined) {
      cancelAnimationFrame(this.#rafId);
      this.#rafId = undefined;
    }
    for (const geo of this.#geometries) {
      geo.dispose();
    }
    for (const mat of this.#materials) {
      mat.dispose();
    }
    for (const tex of this.#textures) {
      tex.dispose();
    }
  }
}
